from django.contrib.auth.models import User
import time
from channels.generic.websocket import AsyncJsonWebsocketConsumer
import asyncio
import json
import re
import time
import uuid
from datetime import timedelta

from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncWebsocketConsumer
from django.conf import settings
from django.db import transaction
from django.db.models import F
from django.db.models.functions import Greatest
from django.utils import timezone

from . import push
from .premium import live_limit
from .models import Live, LiveHeart, Message, Profile, ReadState, Room
from .services import broadcast, can_watch

HEART_CAP = 100
HOST_GRACE = 30
LIVE_WAIT = {}  # live_id -> uzilgan boshlovchini kutish vazifasi


class ChatConsumer(AsyncWebsocketConsumer):
    async def connect(self):
        self.user = self.scope["user"]
        self.rid = int(self.scope["url_route"]["kwargs"]["room_id"])
        if not self.user.is_authenticated or not await self.is_member():
            await self.close()
            return
        self.group = f"room_{self.rid}"
        await self.channel_layer.group_add(self.group, self.channel_name)
        await self.accept()

    async def disconnect(self, code):
        if hasattr(self, "group"):
            await self.channel_layer.group_discard(self.group, self.channel_name)

    async def receive(self, text_data=None, bytes_data=None):
        try:
            data = json.loads(text_data)
        except (ValueError, TypeError):
            return
        if not isinstance(data, dict):
            return
        if data.get("typing"):
            await self.channel_layer.group_send(
                self.group, {"type": "chat.typing", "user": self.user.username})
            return
        text = str(data.get("text") or "").strip()[:2000]
        if text:
            msg = await self.save(text)
            if msg:
                await broadcast(msg, self.user.username)

    async def chat_message(self, event):
        await self.send(text_data=json.dumps({k: v for k, v in event.items() if k != "type"}))
        if event["user"] != self.user.username:
            await self.mark_read()

    async def chat_typing(self, event):
        if event["user"] != self.user.username:
            await self.send(text_data=json.dumps({"typing": event["user"]}))

    @database_sync_to_async
    def is_member(self):
        return Room.objects.filter(id=self.rid, members=self.user).exists()

    @database_sync_to_async
    def save(self, text):
        room = Room.objects.get(id=self.rid)
        bad_link = not room.links and ("://" in text or "www." in text) and not room.is_admin(self.user)
        if bad_link or not room.can_write(self.user):
            return None
        return Message.objects.create(room_id=self.rid, sender=self.user, text=text)

    @database_sync_to_async
    def mark_read(self):
        last = Message.objects.filter(room_id=self.rid).order_by("-id").values_list("id", flat=True).first() or 0
        ReadState.objects.update_or_create(user=self.user, room_id=self.rid, defaults={"last_read": last})


FIRES = {}  # (efir, odam) -> yuborilgan olovchalar
PENDING = {}  # (kim, kimga) -> javob berilmagan qo'ng'iroq
RING_TTL = 60  # soniya: shu vaqt ichida ulansa, qo'ng'iroq yetkaziladi


class NotifyConsumer(AsyncWebsocketConsumer):
    """Bildirishnomalar, onlayn holat va qo'ng'iroq signallari."""
    async def connect(self):
        self.user = self.scope["user"]
        if not self.user.is_authenticated:
            await self.close()
            return
        self.ok = {}
        self.group = f"user_{self.user.id}"
        await self.channel_layer.group_add(self.group, self.channel_name)
        await self.accept()
        await self.touch(True)
        # sayt yopiq paytda kelgan qo'ng'iroq: ulanishi bilan yetkaziladi
        now = time.monotonic()
        for key, call in list(PENDING.items()):
            if now - call["at"] >= RING_TTL:
                PENDING.pop(key, None)
            elif key[1] == self.user.id:
                for data in list(call["msgs"]):
                    await self.call_sig({"from": key[0], "name": call["name"], "data": data})

    async def disconnect(self, code):
        if hasattr(self, "group"):
            await self.channel_layer.group_discard(self.group, self.channel_name)
            await self.touch(False)

    async def receive(self, text_data=None, bytes_data=None):
        try:
            if len(text_data) > 200000:
                return
            d = json.loads(text_data)
        except (ValueError, TypeError):
            return
        if not isinstance(d, dict):
            return
        if d.get("ping"):
            await self.send(text_data='{"pong":1}')
            await self.touch(True)
            return
        try:
            c = d["call"]
            to, data = int(c["to"]), c["data"]
        except (KeyError, ValueError, TypeError):
            return
        if not isinstance(data, dict):
            return
        allowed = self.ok.get(to)
        if allowed != "ok":
            allowed = await self.can_call(to)
            if allowed == "ok":  # faqat ruxsat eslab qolinadi; rad javobi har safar qayta tekshiriladi
                self.ok[to] = allowed
        if allowed == "ok":
            kind, me = data.get("t"), self.user.id
            if kind == "offer":
                PENDING[(me, to)] = {"at": time.monotonic(), "name": self.user.username, "msgs": [data]}
                await self.ring_push(to)
            elif kind == "ice" and (me, to) in PENDING and len(PENDING[(me, to)]["msgs"]) < 60:
                PENDING[(me, to)]["msgs"].append(data)
            elif kind in ("answer", "end", "reject", "busy"):
                if kind == "end" and (me, to) in PENDING:  # qo'ng'iroq qiluvchi javob ololmadi
                    await self.missed(me, to, PENDING[(me, to)]["msgs"][0].get("kind"))
                elif kind in ("reject", "busy") and (to, me) in PENDING:
                    await self.missed(to, me, PENDING[(to, me)]["msgs"][0].get("kind"))
                PENDING.pop((me, to), None)
                PENDING.pop((to, me), None)
                if kind in ("answer", "reject", "busy"):  # shu odamning boshqa oynalari jiringlashdan to'xtaydi
                    await self.channel_layer.group_send(self.group, {
                        "type": "call.sig", "from": to, "name": "", "data": {"t": "elsewhere"},
                        "skip": self.channel_name})
            await self.channel_layer.group_send(f"user_{to}", {
                "type": "call.sig", "from": self.user.id, "name": self.user.username, "data": data})
        elif allowed == "blocked" and data.get("t") == "offer":
            await self.send(text_data=json.dumps({"call": {"from": to, "name": "", "data": {"t": "blocked"}}}))

    @database_sync_to_async
    def missed(self, caller, callee, kind):
        from .models import Message, Room
        room = Room.objects.filter(is_group=False, members=caller).filter(members=callee).first()
        if room:
            text = "📹 Javobsiz video qo‘ng‘iroq" if kind == "video" else "📞 Javobsiz audio qo‘ng‘iroq"
            Message.objects.create(room=room, sender_id=caller, text=text)

    async def notify_message(self, event):
        await self.send(text_data=json.dumps({k: v for k, v in event.items() if k != "type"}))

    async def call_sig(self, event):
        if event.get("skip") == self.channel_name:
            return
        await self.send(text_data=json.dumps({"call": {k: event[k] for k in ("from", "name", "data")}}))

    @database_sync_to_async
    def touch(self, online):
        now = timezone.now()
        vals = {"online_until": now + timedelta(seconds=75) if online else now, "last_seen": now}
        if not Profile.objects.filter(user_id=self.user.id).update(**vals):
            Profile.objects.create(user=self.user, **vals)

    @database_sync_to_async
    def ring_push(self, to):
        room = Room.objects.filter(is_group=False, members=self.user).filter(members=to).first()
        push.notify(f"📞 {self.user.username} qo‘ng‘iroq qilyapti", f"/r/{room.id}/" if room else "/", ids=[to])

    @database_sync_to_async
    def can_call(self, to):
        from . import privacy
        other = User.objects.filter(id=to).first()
        if other and privacy.blocked(self.user, other):
            return "no"
        if to == self.user.id or not Room.objects.filter(
                is_group=False, members=self.user).filter(members=to).exists():
            return "no"
        p = Profile.objects.defer("avatar").filter(user_id=to).first()
        return "blocked" if p and not p.allow_calls else "ok"


class LiveConsumer(AsyncWebsocketConsumer):
    """Jonli efir: izohlar, yuraklar, tomoshabinlar soni va (oddiy rejimda) WebRTC signali."""
    async def connect(self):
        self.user = self.scope["user"]
        self.lid = int(self.scope["url_route"]["kwargs"]["live_id"])
        info = await self.get_live() if self.user.is_authenticated else None
        if not info:
            await self.close()
            return
        self.is_host = info["host"] == self.user.id
        self.peer = uuid.uuid4().hex
        self.last_chat = 0.0
        self.counted = False
        self.chat, self.hostg, self.mine = f"live_{self.lid}", f"livehost_{self.lid}", f"livepeer_{self.peer}"
        for g in (self.chat, self.mine) + ((self.hostg,) if self.is_host else ()):
            await self.channel_layer.group_add(g, self.channel_name)
        await self.accept()
        viewers = 0
        if self.is_host:
            waiting = LIVE_WAIT.pop(self.lid, None)
            if waiting:
                waiting.cancel()
            await self.set_connected()
            self.limit_task = asyncio.ensure_future(self._limit(info["left"]))
        else:
            viewers = await self.bump(1)
            self.counted = True
            await self.channel_layer.group_send(self.chat, {"type": "live.count", "n": viewers})
        await self.send(text_data=json.dumps({"hello": {
            "peer": self.peer, "host": self.is_host, "left": info["left"], "likes": info["likes"],
            "hearts_left": max(0, HEART_CAP - info["mine"]), "viewers": viewers}}))

    async def disconnect(self, code):
        if not hasattr(self, "chat"):
            return
        task = getattr(self, "limit_task", None)
        if task:
            task.cancel()
        if self.is_host:
            if not getattr(self, "done", False):  # aloqa uzildi: 30 soniya kutamiz
                LIVE_WAIT[self.lid] = asyncio.ensure_future(self._grace())
        else:
            if self.counted:
                n = await self.bump(-1)
                await self.channel_layer.group_send(self.chat, {"type": "live.count", "n": n})
            await self.channel_layer.group_send(self.hostg, {
                "type": "live.sig", "from": self.peer, "data": {"t": "leave"}})
        for g in (self.chat, self.mine, self.hostg):
            await self.channel_layer.group_discard(g, self.channel_name)

    async def _grace(self):
        await asyncio.sleep(HOST_GRACE)
        LIVE_WAIT.pop(self.lid, None)
        await self.finish()

    async def _limit(self, secs):
        try:
            await asyncio.sleep(secs)
        except asyncio.CancelledError:
            return
        await self.finish("limit")
        await self.close()

    async def receive(self, text_data=None, bytes_data=None):
        try:
            if len(text_data) > 30000:
                return
            d = json.loads(text_data)
        except (ValueError, TypeError):
            return
        if not isinstance(d, dict):
            return
        if d.get("text"):
            now = time.monotonic()
            if now - self.last_chat < 0.4:
                return
            self.last_chat = now
            await self.channel_layer.group_send(self.chat, {
                "type": "live.chat", "user": self.user.username, "text": str(d["text"]).strip()[:300],
                "host": self.is_host})
        elif d.get("fire") and not self.is_host:
            key = (self.lid, self.user.id)
            if FIRES.get(key, 0) < 100:
                FIRES[key] = FIRES.get(key, 0) + 1
                await self.channel_layer.group_send(self.chat, {"type": "live.fire"})
        elif "like" in d and not self.is_host:
            try:
                k = max(1, min(int(d["like"]), 5))
            except (ValueError, TypeError):
                return
            added, total = await self.add_hearts(k)
            if added:
                await self.channel_layer.group_send(self.chat, {
                    "type": "live.heart", "k": added, "u": self.user.username, "total": total})
        elif self.is_host and d.get("end"):
            await self.finish()
            await self.close()
        elif isinstance(d.get("data"), dict):
            if self.is_host:
                to = str(d.get("to", ""))
                if not re.fullmatch(r"[0-9a-f]{32}", to):
                    return
                target = f"livepeer_{to}"
            else:
                target = self.hostg
            await self.channel_layer.group_send(target, {"type": "live.sig", "from": self.peer, "data": d["data"]})

    async def finish(self, reason=""):
        """Efirni tugatadi va tomoshabinlarga xabar beradi (bir marta)."""
        if getattr(self, "done", False):
            return
        self.done = True
        await self.end_live()
        await self.channel_layer.group_send(self.chat, {"type": "live.ended", "reason": reason})

    async def live_sig(self, e):
        await self.send(text_data=json.dumps({"sig": {"from": e["from"], "data": e["data"]}}))

    async def live_fire(self, e):
        await self.send(text_data='{"fire":1}')

    async def live_chat(self, e):
        await self.send(text_data=json.dumps({"chat": {"user": e["user"], "text": e["text"], "host": e["host"]}}))

    async def live_count(self, e):
        await self.send(text_data=json.dumps({"count": e["n"]}))

    async def live_heart(self, e):
        await self.send(text_data=json.dumps({"heart": {"k": e["k"], "u": e["u"]}, "likes": e["total"]}))

    async def live_ended(self, e):
        await self.send(text_data=json.dumps({"ended": True, "reason": e.get("reason", "")}))

    @database_sync_to_async
    def get_live(self):
        lv = Live.objects.select_related("host").filter(id=self.lid, ended__isnull=True).first()
        if not lv:
            return None
        age = (timezone.now() - lv.started).total_seconds()
        limit = live_limit(lv.host_id)
        if age >= limit:
            Live.objects.filter(id=lv.id).update(ended=timezone.now(), connected=False)
            return None
        if not can_watch(self.user, lv):
            return None
        mine = LiveHeart.objects.filter(live=lv, user=self.user).values_list("n", flat=True).first() or 0
        return {"host": lv.host_id, "left": int(limit - age), "likes": lv.likes, "mine": mine}

    @database_sync_to_async
    def set_connected(self):
        Live.objects.filter(id=self.lid).update(connected=True, viewers=0)

    @database_sync_to_async
    def bump(self, delta):
        Live.objects.filter(id=self.lid).update(viewers=Greatest(F("viewers") + delta, 0))
        return Live.objects.filter(id=self.lid).values_list("viewers", flat=True).first() or 0

    @database_sync_to_async
    def add_hearts(self, k):
        with transaction.atomic():
            h, _ = LiveHeart.objects.select_for_update().get_or_create(live_id=self.lid, user=self.user)
            added = min(k, max(0, HEART_CAP - h.n))
            if added:
                h.n += added
                h.save(update_fields=["n"])
                Live.objects.filter(id=self.lid).update(likes=F("likes") + added)
            total = Live.objects.filter(id=self.lid).values_list("likes", flat=True).first() or 0
        return added, total

    @database_sync_to_async
    def end_live(self):
        Live.objects.filter(id=self.lid, host=self.user).update(ended=timezone.now(), connected=False)


class GroupCallConsumer(AsyncJsonWebsocketConsumer):
    """Guruh video qo'ng'irog'i signallari. Video brauzerlar orasida to'g'ridan-to'g'ri o'tadi."""
    async def connect(self):
        self.user, rid = self.scope["user"], self.scope["url_route"]["kwargs"]["room_id"]
        self.group = None
        if not self.user.is_authenticated or not await database_sync_to_async(
                Room.objects.filter(id=rid, is_group=True, members=self.user).exists)():
            return await self.close()
        self.group = f"gcall_{rid}"
        await self.channel_layer.group_add(self.group, self.channel_name)
        await self.accept()
        await self.send_json({"t": "me", "id": self.channel_name})
        await self.relay({"t": "join"})

    async def relay(self, data, to=None):
        msg = {"type": "gc.msg", "to": to, "data": dict(data, sender=self.channel_name, name=self.user.username)}
        await self.channel_layer.group_send(self.group, msg)

    async def receive_json(self, content):
        if isinstance(content, dict) and content.get("to") and content.get("t") in ("offer", "answer", "ice", "full"):
            await self.relay({k: content.get(k) for k in ("t", "sdp", "c")}, content["to"])

    async def gc_msg(self, e):
        if e["data"]["sender"] != self.channel_name and e["to"] in (None, self.channel_name):
            await self.send_json(e["data"])

    async def disconnect(self, code):
        if self.group:
            await self.relay({"t": "leave"})
            await self.channel_layer.group_discard(self.group, self.channel_name)
