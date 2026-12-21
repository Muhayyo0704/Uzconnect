import json
from channels.generic.websocket import AsyncWebsocketConsumer
from channels.db import database_sync_to_async
from django.utils import timezone
from .models import Room, Message, LiveRoom

class NotifyConsumer(AsyncWebsocketConsumer):
    async def connect(self):
        self.group_name = "notify_global"
        await self.channel_layer.group_add(self.group_name, self.channel_name)
        await self.accept()

    async def disconnect(self, code):
        await self.channel_layer.group_discard(self.group_name, self.channel_name)

    async def receive(self, text_data=None, bytes_data=None):
        if text_data == '{"ping":1}':
            await self.send(text_data='{"pong":1}')

    async def notify_event(self, event):
        await self.send(text_data=json.dumps(event["payload"]))

class ChatConsumer(AsyncWebsocketConsumer):
    async def connect(self):
        self.room_slug = self.scope["url_route"]["kwargs"]["room_slug"]
        self.group_name = f"chat_{self.room_slug}"
        await self.channel_layer.group_add(self.group_name, self.channel_name)
        await self.accept()

    async def disconnect(self, code):
        await self.channel_layer.group_discard(self.group_name, self.channel_name)

    async def receive(self, text_data=None, bytes_data=None):
        if not text_data:
            return
        data = json.loads(text_data)
        user = self.scope.get("user")
        username = user.username if user and user.is_authenticated else "guest"

        if data.get("typing"):
            await self.channel_layer.group_send(self.group_name, {
                "type": "chat_event",
                "payload": {"typing": username},
            })
            return

        if data.get("delete_id") and user and user.is_authenticated:
            deleted = await self.delete_message(int(data["delete_id"]), user)
            if deleted:
                await self.channel_layer.group_send(self.group_name, {
                    "type": "chat_event",
                    "payload": {"delete_id": int(data["delete_id"])},
                })
            return

        if data.get("text") and user and user.is_authenticated:
            msg = await self.save_text_message(self.room_slug, user, data["text"].strip())
            if msg:
                payload = {
                    "id": msg.id,
                    "user": username,
                    "uc_id": f"UZ-{100000 + user.id}",
                    "kind": "text",
                    "text": msg.text,
                    "time": timezone.localtime(msg.created_at).strftime("%H:%M"),
                }
                await self.channel_layer.group_send(self.group_name, {"type": "chat_event", "payload": payload})
                await self.channel_layer.group_send("notify_global", {
                    "type": "notify_event",
                    "payload": {"room": self.room_slug, "user": username, "text": msg.text},
                })

    async def chat_event(self, event):
        await self.send(text_data=json.dumps(event["payload"]))

    @database_sync_to_async
    def save_text_message(self, slug, user, text):
        room = Room.objects.filter(slug=slug).first()
        if not room:
            return None
        if room.kind == "channel" and not (room.owner_id == user.id or room.admins.filter(id=user.id).exists()):
            return None
        return Message.objects.create(room=room, sender=user, kind="text", text=text)

    @database_sync_to_async
    def delete_message(self, msg_id, user):
        msg = Message.objects.select_related("room").filter(id=msg_id).first()
        if not msg:
            return False
        room = msg.room
        is_admin = room.owner_id == user.id or room.admins.filter(id=user.id).exists()
        if msg.sender_id == user.id or is_admin:
            msg.delete()
            return True
        return False

class LiveConsumer(AsyncWebsocketConsumer):
    async def connect(self):
        self.live_id = self.scope["url_route"]["kwargs"]["live_id"]
        self.group_name = f"live_{self.live_id}"
        await self.channel_layer.group_add(self.group_name, self.channel_name)
        await self.accept()
        likes = await self.get_likes(self.live_id)
        await self.send(text_data=json.dumps({
            "hello": {"likes": likes, "viewers": 1, "hearts_left": 100, "left": 3600}
        }))

    async def disconnect(self, code):
        await self.channel_layer.group_discard(self.group_name, self.channel_name)

    async def receive(self, text_data=None, bytes_data=None):
        if not text_data:
            return
        data = json.loads(text_data)
        user = self.scope.get("user")
        username = user.username if user and user.is_authenticated else "guest"
        if data.get("end"):
            await self.channel_layer.group_send(self.group_name, {"type": "live_event", "payload": {"ended": True, "reason": "host"}})
            return
        if "sig" in data:
            await self.channel_layer.group_send(self.group_name, {"type": "live_event", "payload": {"sig": {"from": username, "data": data["sig"]}}})
            return
        if "text" in data:
            await self.channel_layer.group_send(self.group_name, {
                "type": "live_event",
                "payload": {"chat": {"user": username, "text": data["text"], "host": False}},
            })
        elif "like" in data:
            k = int(data["like"] or 1)
            likes = await self.inc_likes(self.live_id, k)
            await self.channel_layer.group_send(self.group_name, {
                "type": "live_event",
                "payload": {"heart": {"u": username, "k": k}, "likes": likes},
            })

    async def live_event(self, event):
        await self.send(text_data=json.dumps(event["payload"]))

    @database_sync_to_async
    def get_likes(self, uid):
        obj = LiveRoom.objects.filter(uid=uid).first()
        return obj.likes if obj else 0

    @database_sync_to_async
    def inc_likes(self, uid, k):
        obj = LiveRoom.objects.filter(uid=uid).first()
        if not obj:
            return k
        obj.likes += k
        obj.save(update_fields=["likes"])
        return obj.likes

class CallConsumer(AsyncWebsocketConsumer):
    async def connect(self):
        self.room_slug = self.scope["url_route"]["kwargs"]["room_slug"]
        self.group_name = f"call_{self.room_slug}"
        await self.channel_layer.group_add(self.group_name, self.channel_name)
        await self.accept()

    async def disconnect(self, code):
        await self.channel_layer.group_discard(self.group_name, self.channel_name)

    async def receive(self, text_data=None, bytes_data=None):
        if not text_data:
            return
        data = json.loads(text_data)
        user = self.scope.get("user")
        sender = user.username if user and user.is_authenticated else "guest"
        data["from"] = sender
        await self.channel_layer.group_send(self.group_name, {"type": "call_event", "payload": data})

    async def call_event(self, event):
        await self.send(text_data=json.dumps(event["payload"]))
