import re
from django.contrib.auth.decorators import login_required
from django.contrib.auth.models import User
from django.contrib import messages
from django.shortcuts import redirect
from django.views.decorators.http import require_POST
from .models import Bot, PushAd, Room


@login_required
@require_POST
def bot_create(request):
    P = request.POST
    name = P.get("name", "").strip().lower()
    if not name.endswith("_bot"):
        name += "_bot"
    if not re.fullmatch(r"[a-z0-9_]{5,30}", name):
        messages.error(request, "Bot nomi: lotin harflari, raqam va _")
    elif Bot.objects.filter(owner=request.user).count() >= 5:
        messages.error(request, "Ko‘pi bilan 5 ta bot")
    elif User.objects.filter(username__iexact=name).exists():
        messages.error(request, "Bu nom band")
    else:
        u = User.objects.create_user(name)  # parolsiz: botga kirib bo'lmaydi
        Bot.objects.create(owner=request.user, user=u, hello=P.get("hello", "")[:500] or "Salom!",
                           rules=P.get("rules", "")[:4000])
        r = Room.objects.create()
        r.members.add(request.user, u)
        return redirect("room", room_id=r.id)
    return redirect("settings")


@login_required
@require_POST
def bot_delete(request, bid):
    b = Bot.objects.filter(id=bid, owner=request.user).first()
    if b:
        b.user.delete()
    return redirect("settings")


@login_required
@require_POST
def ad_create(request):
    text = request.POST.get("text", "").strip()[:160]
    link = request.POST.get("link", "").strip()[:200]
    if text and (not link or link.startswith("https://")):
        PushAd.objects.create(user=request.user, text=text, link=link)
        messages.success(request, "Reklama qabul qilindi. To‘lov tasdiqlangach yuboriladi.")
    else:
        messages.error(request, "Matn yozing; havola https:// bilan boshlansin")
    return redirect("settings")
