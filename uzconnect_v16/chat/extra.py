import os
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
        return redirect("bot_manage", bid=Bot.objects.get(user=u).id)
    return redirect("bots")


@login_required
@require_POST
def bot_delete(request, bid):
    b = Bot.objects.filter(id=bid, owner=request.user).first()
    if b:
        b.user.delete()
    return redirect("bots")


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


from datetime import timedelta
from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.http import JsonResponse
from django.utils import timezone
from .models import Live, LiveReport, Strike

STOP_AFTER = 100  # shuncha xil odam spam bossa, efir to'xtaydi
STRIKE_AFTER = int(os.environ.get("SPAM_LIMIT", "100"))  # shunchasida jazo avtomatik beriladi


def stop_live(live):
    Live.objects.filter(id=live.id).update(ended=timezone.now(), connected=False)
    async_to_sync(get_channel_layer().group_send)(f"live_{live.id}", {"type": "live.ended", "reason": ""})


def give_strike(live):
    """30 kun efir yopiladi; 3-marta akkaunt bloklanadi."""
    host = live.host
    _, new = Strike.objects.get_or_create(live=live, defaults={"user": host})
    if new:
        stop_live(live)
        if host.strikes.count() >= 3 and not host.is_superuser:
            host.is_active = False
            host.save(update_fields=["is_active"])


def live_ban_until(user):
    last = user.strikes.order_by("-created").first()
    until = last.created + timedelta(days=30) if last else None
    return until if until and until > timezone.now() else None


@login_required
@require_POST
def live_report(request, live_id):
    live = Live.objects.filter(id=live_id, started__gte=timezone.now() - timedelta(hours=4)).exclude(host=request.user).first()
    if live:
        LiveReport.objects.get_or_create(live=live, user=request.user)
        n = live.reports.count()
        if n >= STRIKE_AFTER:
            give_strike(live)
        elif n >= STOP_AFTER and not live.ended:
            stop_live(live)
    return JsonResponse({"ok": True})
