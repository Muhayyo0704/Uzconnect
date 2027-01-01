"""UzConnect botlari: avto javob, AI, egasi qo'lda javob berishi va xabar tarqatish."""
import json
import os
import threading
import urllib.request
from datetime import timedelta

from asgiref.sync import async_to_sync
from django.contrib import messages
from django.contrib.auth.decorators import login_required
from django.db import close_old_connections, transaction
from django.db.models import F, Q
from django.http import HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.utils import timezone
from django.views.decorators.http import require_POST

from . import privacy
from .models import AiPlus, Bot, Message, Room


def say(room, bot, text):
    from .consumers import broadcast
    m = Message.objects.create(room=room, sender=bot.user, text=text[:4000])
    async_to_sync(broadcast)(m, bot.user.username)


def ai_answer(bot, room):
    """AI javobi egasining kunlik AI limitidan hisoblanadi."""
    base, key, model = (os.environ.get(k, "") for k in ("LLM_BASE_URL", "LLM_API_KEY", "LLM_MODEL"))
    if not (bot.ai and base and key and model):
        return ""
    today = timezone.localdate()
    a, _ = AiPlus.objects.get_or_create(user=bot.owner)
    AiPlus.objects.filter(id=a.id).exclude(day=today).update(day=today, used=0)
    limit = a.daily if a.until and a.until > timezone.now() else AiPlus.FREE
    if not AiPlus.objects.filter(id=a.id, used__lt=limit).update(used=F("used") + 1):
        return ""
    system = ("Sen biznesning mijozlarga javob beruvchi botisan. Faqat quyidagi ma'lumot asosida qisqa va xushmuomala "
              "javob ber. Bilmasang, operator javob berishini ayt.\n" + bot.about)
    history = [{"role": "assistant" if m.sender_id == bot.user_id else "user", "content": m.text[:1000]}
               for m in reversed(room.messages.order_by("-created")[:8]) if m.text]
    body = json.dumps({"model": model, "messages": [{"role": "system", "content": system}] + history}).encode()
    req = urllib.request.Request(base.rstrip("/") + "/chat/completions", body,
                                 {"Content-Type": "application/json", "Authorization": "Bearer " + key})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.load(r)["choices"][0]["message"]["content"]
    except Exception:
        return ""


def answer(bot_id, room_id, text):
    bot = Bot.objects.select_related("user", "owner").filter(id=bot_id, active=True).first()
    room = Room.objects.filter(id=room_id).first()
    if not bot or not room or bot.paused.filter(id=room_id).exists():
        return
    reply = bot.hello if text.strip() == "/start" else bot.match(text) or ai_answer(bot, room)
    if not reply and not bot.token_hash:  # API ulangan bo'lsa, qolganiga dastur javob beradi
        reply = bot.fallback or bot.hello
    if reply:
        say(room, bot, reply)


def on_message(message):
    bot = Bot.objects.filter(user__rooms=message.room).exclude(user=message.sender).first()
    if not bot:
        return

    def work():
        try:
            answer(bot.id, message.room_id, message.text)
        finally:
            close_old_connections()
    transaction.on_commit(lambda: threading.Thread(target=work, daemon=True).start())


def chats(bot):
    return Room.objects.filter(is_group=False, members=bot.user)


@login_required
def panel(request):
    return render(request, "bots.html", {"bots": request.user.bots.select_related("user")})


@login_required
def manage(request, bid):
    bot = get_object_or_404(Bot.objects.select_related("user"), id=bid, owner=request.user)
    P = request.POST
    if request.method == "POST":
        act = P.get("act")
        if act == "save":
            bot.hello = P.get("hello", "").strip()[:500] or "Salom!"
            bot.fallback = P.get("fallback", "").strip()[:500]
            bot.rules, bot.about = P.get("rules", "")[:4000], P.get("about", "")[:4000]
            bot.buttons = P.get("buttons", "")[:500]
            bot.ai, bot.active = "ai" in P, "active" in P
            bot.save()
            messages.success(request, "Saqlandi")
        elif act == "cast":
            text = P.get("text", "").strip()[:1000]
            if bot.last_cast and bot.last_cast > timezone.now() - timedelta(days=1):
                messages.error(request, "Tarqatish kuniga 1 marta")
            elif text:
                bot.last_cast = timezone.now()
                bot.save(update_fields=["last_cast"])
                n = 0
                for room in chats(bot):  # faqat botga o'zi yozganlar, bloklamaganlar
                    u = room.members.exclude(id=bot.user_id).first()
                    if u and not privacy.blocked(u, bot.user) and room.messages.filter(sender=u).exists():
                        say(room, bot, text)
                        n += 1
                messages.success(request, f"{n} kishiga yuborildi")
        return redirect("bot_manage", bid=bot.id)
    people = []
    for room in chats(bot):
        u = room.members.exclude(id=bot.user_id).first()
        last = room.messages.order_by("-created").first()
        if u and last:
            people.append((last.created, room, u, last))
    people.sort(key=lambda x: x[0], reverse=True)
    return render(request, "bot_manage.html", {"bot": bot, "people": [x[1:] for x in people[:50]], "total": len(people),
                                               "link": request.build_absolute_uri(f"/b/{bot.user.username}/")})


@login_required
def talk(request, bid, room_id):
    """Egasi mijozga bot nomidan javob beradi."""
    bot = get_object_or_404(Bot.objects.select_related("user"), id=bid, owner=request.user)
    room = get_object_or_404(chats(bot), id=room_id)
    if request.method == "POST":
        u = room.members.exclude(id=bot.user_id).first()
        if "resume" in request.POST:
            bot.paused.remove(room)
        elif request.POST.get("text", "").strip() and u and not privacy.blocked(u, bot.user):
            bot.paused.add(room)  # operator yozdi: avto javob to'xtaydi
            say(room, bot, request.POST["text"].strip())
        return redirect("bot_talk", bid=bid, room_id=room_id)
    return render(request, "bot_talk.html", {"bot": bot, "msgs": list(reversed(room.messages.select_related("sender").order_by("-created")[:60])),
                                             "paused": bot.paused.filter(id=room.id).exists()})


@login_required
def open_bot(request, name):
    bot = get_object_or_404(Bot.objects.select_related("user"), user__username__iexact=name)
    room = chats(bot).filter(members=request.user).first()
    if not room:
        room = Room.objects.create()
        room.members.add(request.user, bot.user)
        say(room, bot, bot.hello)
    return redirect("room", room_id=room.id)


@login_required
def buttons(request, room_id):
    room = get_object_or_404(request.user.rooms, id=room_id, is_group=False)
    bot = Bot.objects.filter(user__rooms=room).exclude(user=request.user).first()
    items = [x.strip()[:40] for x in bot.buttons.splitlines() if x.strip()][:8] if bot and bot.active else []
    return JsonResponse({"items": items})
