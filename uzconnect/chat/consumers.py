import json
import re
import uuid
from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncWebsocketConsumer
from django.utils import timezone
from .models import Room, Message, ReadState, Live
from .services import broadcast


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
        return Message.objects.create(room_id=self.rid, sender=self.user, text=text)

    @database_sync_to_async
    def mark_read(self):
        last = Message.objects.filter(room_id=self.rid).order_by("-id").values_list("id", flat=True).first() or 0
        ReadState.objects.update_or_create(user=self.user, room_id=self.rid, defaults={"last_read": last})


class NotifyConsumer(AsyncWebsocketConsumer):
    """Bildirishnomalar va qo'ng'iroq signallari (faqat shaxsiy suhbatdoshlar o'rtasida)."""
    async def connect(self):
        self.user = self.scope["user"]
        if not self.user.is_authenticated:
            await self.close()
            return
        self.ok = {}
        self.group = f"user_{self.user.id}"
        await self.channel_layer.group_add(self.group, self.channel_name)
        await self.accept()

    async def disconnect(self, code):
        if hasattr(self, "group"):
            await self.channel_layer.group_discard(self.group, self.channel_name)

    async def receive(self, text_data=None, bytes_data=None):
        try:
            if len(text_data) > 30000:
                return
            d = json.loads(text_data)["call"]
            to, data = int(d["to"]), d["data"]
        except (ValueError, TypeError, KeyError):
            return
        if not isinstance(data, dict):
            return
        if to not in self.ok:
            self.ok[to] = await self.can_call(to)
        if self.ok[to]:
            await self.channel_layer.group_send(f"user_{to}", {
                "type": "call.sig", "from": self.user.id, "name": self.user.username, "data": data})

    async def notify_message(self, event):
        await self.send(text_data=json.dumps({k: v for k, v in event.items() if k != "type"}))

    async def call_sig(self, event):
        await self.send(text_data=json.dumps({"call": {k: event[k] for k in ("from", "name", "data")}}))

    @database_sync_to_async
    def can_call(self, to):
        return to != self.user.id and Room.objects.filter(
            is_group=False, members=self.user).filter(members=to).exists()


class LiveConsumer(AsyncWebsocketConsumer):
    """Jonli efir: WebRTC signali + efir chati. Boshlovchi har bir tomoshabin bilan alohida ulanadi."""
    async def connect(self):
        self.user = self.scope["user"]
        self.lid = int(self.scope["url_route"]["kwargs"]["live_id"])
        info = await self.get_live() if self.user.is_authenticated else None
        if not info:
            await self.close()
            return
        self.is_host = info == self.user.id
        self.peer = uuid.uuid4().hex
        self.chat, self.hostg, self.mine = f"live_{self.lid}", f"livehost_{self.lid}", f"livepeer_{self.peer}"
        for g in (self.chat, self.mine) + ((self.hostg,) if self.is_host else ()):
            await self.channel_layer.group_add(g, self.channel_name)
        await self.accept()
        if self.is_host:
            await self.set_connected()
        await self.send(text_data=json.dumps({"hello": {"peer": self.peer, "host": self.is_host}}))

    async def disconnect(self, code):
        if not hasattr(self, "chat"):
            return
        if self.is_host:
            await self.finish()
        else:
            await self.channel_layer.group_send(self.hostg, {
                "type": "live.sig", "from": self.peer, "data": {"t": "leave"}})
        for g in (self.chat, self.mine, self.hostg):
            await self.channel_layer.group_discard(g, self.channel_name)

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
            await self.channel_layer.group_send(self.chat, {
                "type": "live.chat", "user": self.user.username, "text": str(d["text"])[:300]})
        elif self.is_host and "count" in d:
            await self.channel_layer.group_send(self.chat, {"type": "live.count", "n": int(d["count"])})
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

    async def finish(self):
        """Efirni tugatadi va tomoshabinlarga xabar beradi (bir marta)."""
        if getattr(self, "done", False):
            return
        self.done = True
        await self.end_live()
        await self.channel_layer.group_send(self.chat, {"type": "live.ended"})

    async def live_sig(self, e):
        await self.send(text_data=json.dumps({"sig": {"from": e["from"], "data": e["data"]}}))

    async def live_chat(self, e):
        await self.send(text_data=json.dumps({"chat": {"user": e["user"], "text": e["text"]}}))

    async def live_count(self, e):
        await self.send(text_data=json.dumps({"count": e["n"]}))

    async def live_ended(self, e):
        await self.send(text_data=json.dumps({"ended": True}))

    @database_sync_to_async
    def get_live(self):
        lv = Live.objects.filter(id=self.lid, ended__isnull=True).first()
        return lv.host_id if lv else None

    @database_sync_to_async
    def set_connected(self):
        Live.objects.filter(id=self.lid).update(connected=True)

    @database_sync_to_async
    def end_live(self):
        Live.objects.filter(id=self.lid, host=self.user).update(ended=timezone.now(), connected=False)
