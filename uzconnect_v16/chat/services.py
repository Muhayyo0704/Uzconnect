from channels.db import database_sync_to_async
from channels.layers import get_channel_layer
import base64
import hashlib
import hmac
import json
import time

from django.conf import settings
from django.contrib.auth import get_user_model
from django.utils import timezone

User = get_user_model()
GENERAL = "🌍 Umumiy chat"


def get_profile(user):
    """Profil (rasm baytlarisiz). Bo'lmasa yaratadi."""
    from .models import Profile
    p = Profile.objects.defer("avatar").filter(user=user).first()
    return p or Profile.objects.create(user=user)


def contact_ids(user):
    """Do'stlar: qo'shilgan do'stlar + umumiy chatdan tashqari biror xonada birga bo'lgan odamlar (va o'zi)."""
    from .models import Friend
    rooms = user.rooms.exclude(name=GENERAL, is_group=True).exclude(is_public=True)
    ids = set(User.objects.filter(rooms__in=rooms).values_list("id", flat=True))
    ids.update(Friend.objects.filter(user=user).values_list("friend_id", flat=True))
    ids.add(user.id)
    return ids


def can_watch(user, live):
    """Efirni kim ko'ra oladi: egasi, yoki «Hamma» bo'lsa har kim, «Do'stlar» bo'lsa faqat do'stlar."""
    if live.host_id == user.id:
        return True
    from .privacy import blocked
    if blocked(user, live.host):
        return False
    if live.room_id:
        if live.room.banned.filter(id=user.id).exists():
            return False
        return live.public or live.room.members.filter(id=user.id).exists()
    return get_profile(live.host).live_audience == "all" or user.id in contact_ids(live.host)


def livekit_token(identity, name, room, can_publish):
    """LiveKit uchun kirish tokeni (HS256 JWT), qo'shimcha kutubxonasiz."""
    now = int(time.time())
    payload = {"iss": settings.LIVEKIT_API_KEY, "sub": identity, "name": name, "nbf": now, "exp": now + 4 * 3600,
               "video": {"room": room, "roomJoin": True, "canPublish": can_publish,
                         "canSubscribe": True, "canPublishData": False}}
    b64 = lambda b: base64.urlsafe_b64encode(b).rstrip(b"=")
    head = b64(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())
    body = b64(json.dumps(payload).encode())
    sig = b64(hmac.new(settings.LIVEKIT_API_SECRET.encode(), head + b"." + body, hashlib.sha256).digest())
    return (head + b"." + body + b"." + sig).decode()


@database_sync_to_async
def _others(room_id, sender_id):
    return list(User.objects.filter(rooms=room_id).exclude(id=sender_id).values_list("id", flat=True)[:1001])


async def broadcast(m, username):
    """Xabarni xonadagilarga va boshqa a'zolarning bildirishnoma kanaliga yuboradi."""
    layer = get_channel_layer()
    when = timezone.localtime(m.created).strftime("%H:%M")
    image = f"/img/{m.id}/" if m.has_image else ""
    await layer.group_send(f"room_{m.room_id}", {
        "type": "chat.message", "id": m.id, "user": username,
        "text": m.text, "time": when, "image": image, "kind": m.kind, "name": m.filename})
    preview = (m.text[:60] or "📎 Fayl")
    from .push import notify
    ids = await _others(m.room_id, m.sender_id)
    if len(ids) > 1000:  # juda katta guruhda push yuborilmaydi
        return
    await database_sync_to_async(notify)(f"{username}: {preview}", f"/r/{m.room_id}/", ids)
    for uid in ids:
        await layer.group_send(f"user_{uid}", {
            "type": "notify.message", "room": m.room_id, "user": username, "text": preview})
