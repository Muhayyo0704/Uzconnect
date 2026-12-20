from channels.db import database_sync_to_async
from channels.layers import get_channel_layer
from django.contrib.auth import get_user_model
from django.utils import timezone

User = get_user_model()


@database_sync_to_async
def _others(room_id, sender_id):
    return list(User.objects.filter(rooms=room_id).exclude(id=sender_id).values_list("id", flat=True))


async def broadcast(m, username):
    """Xabarni xonadagilarga va boshqa a'zolarning bildirishnoma kanaliga yuboradi."""
    layer = get_channel_layer()
    when = timezone.localtime(m.created).strftime("%H:%M")
    image = f"/img/{m.id}/" if m.has_image else ""
    await layer.group_send(f"room_{m.room_id}", {
        "type": "chat.message", "id": m.id, "user": username,
        "text": m.text, "time": when, "image": image})
    preview = (m.text[:60] or "📷 Rasm")
    for uid in await _others(m.room_id, m.sender_id):
        await layer.group_send(f"user_{uid}", {
            "type": "notify.message", "room": m.room_id, "user": username, "text": preview})
