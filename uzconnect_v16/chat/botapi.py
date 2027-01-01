"""Tashqi dasturlar uchun bot API. Token faqat Authorization sarlavhasida yuboriladi."""
import hashlib
import json
import secrets

from django.contrib import messages
from django.contrib.auth.decorators import login_required
from django.core.cache import cache
from django.http import JsonResponse
from django.shortcuts import get_object_or_404, redirect
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_GET, require_POST

from . import privacy
from .bots import chats, say
from .models import Bot, Message


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def find_bot(request):
    kind, _, token = request.headers.get("Authorization", "").partition(" ")
    if kind != "Bearer" or not token:
        return None
    return Bot.objects.select_related("user").filter(token_hash=digest(token), active=True).first()


def fail(code, text):
    return JsonResponse({"ok": False, "error": text}, status=code)


@login_required
@require_POST
def new_token(request, bid):
    bot = get_object_or_404(Bot, id=bid, owner=request.user)
    if "off" in request.POST:
        bot.token_hash = ""
    else:
        token = secrets.token_urlsafe(32)
        bot.token_hash = digest(token)
        messages.success(request, f"Token (faqat hozir ko‘rinadi, saqlab oling): {token}")
    bot.save(update_fields=["token_hash"])
    return redirect("bot_manage", bid=bot.id)


@require_GET
def updates(request):
    bot = find_bot(request)
    if not bot:
        return fail(401, "token noto'g'ri")
    after = request.GET.get("after", "0")
    after = int(after) if after.isdecimal() and len(after) < 15 else 0
    qs = (Message.objects.filter(room__in=chats(bot), id__gt=after).exclude(sender=bot.user)
          .select_related("sender").order_by("id")[:100])
    return JsonResponse({"ok": True, "result": [
        {"id": m.id, "chat_id": m.room_id, "from": m.sender.username, "text": m.text,
         "date": int(m.created.timestamp())} for m in qs]})


@csrf_exempt
@require_POST
def send(request):
    bot = find_bot(request)
    if not bot:
        return fail(401, "token noto'g'ri")
    try:
        data = json.loads(request.body)
        chat_id, text = int(data["chat_id"]), str(data["text"]).strip()
    except (ValueError, KeyError, TypeError):
        return fail(400, "chat_id va text kerak")
    room = chats(bot).filter(id=chat_id).first()
    user = room and room.members.exclude(id=bot.user_id).first()
    # faqat botga o'zi yozgan va uni bloklamagan odamga
    if not text or not user or privacy.blocked(user, bot.user) or not room.messages.filter(sender=user).exists():
        return fail(403, "bu chatga yozib bo'lmaydi")
    key = f"botsend:{bot.id}"
    cache.add(key, 0, 60)
    if cache.incr(key) > 60:
        return fail(429, "daqiqasiga 60 ta xabar")
    say(room, bot, text)
    return JsonResponse({"ok": True})
