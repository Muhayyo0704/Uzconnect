import json
import os
import urllib.request

from django.conf import settings
from django.contrib.auth.decorators import login_required
from django.db import transaction
from django.http import JsonResponse
from django.shortcuts import redirect, render
from django.urls import reverse
from django.utils import timezone
from django.views.decorators.http import require_POST

from . import click, payme
from .models import AiPlus, Message
from .plans import PLANS

SYSTEM = ("Sen UzConnect-AI san, UzConnect ichidagi yordamchi. Foydalanuvchi tilida javob ber. "
          "Dasturlash kodini ``` bloklari ichida to'liq yoz.")

STYLES = {"short": " Javobni qisqa yoz.", "long": " Batafsil, qadam-baqadam yoz.", "biz": " Biznes, kontent va reklama matnlariga e'tibor ber."}


@login_required
def page(request):
    a, _ = AiPlus.objects.get_or_create(user=request.user)
    return render(request, "ai.html", {"plus": bool(a.until and a.until > timezone.now()), "a": a,
                                       "free": AiPlus.FREE, "payme": payme.enabled(), "click": click.enabled(),
                                       "plans": [(k, p[0], f"{p[1]:,}".replace(",", " "), p[4]) for k, p in PLANS.items() if p[3] == "ai"],
                                       "pay": os.environ.get("PAY_DETAILS", "")})


@login_required
@require_POST
def upgrade(request):
    AiPlus.objects.filter(user=request.user).update(requested=True)
    return redirect("ai")


@login_required
@require_POST
def ask(request):
    base, key, model = (os.environ.get(k, "") for k in ("LLM_BASE_URL", "LLM_API_KEY", "LLM_MODEL"))
    if not (base and key and model):
        return JsonResponse({"error": "UzConnect-AI hali ulanmagan."}, status=503)
    try:
        history = [{"role": m["role"], "content": str(m["content"])[:8000]}
                   for m in json.loads(request.body)["messages"][-10:] if m["role"] in ("user", "assistant")]
        style = str(json.loads(request.body).get("style", ""))
    except (ValueError, KeyError, TypeError):
        return JsonResponse({"error": "bad"}, status=400)
    today = timezone.localdate()
    with transaction.atomic():
        a, _ = AiPlus.objects.select_for_update().get_or_create(user=request.user)
        if a.day != today:
            a.day, a.used = today, 0
        limit = a.daily if a.until and a.until > timezone.now() else AiPlus.FREE
        if a.used >= limit:
            return JsonResponse({"error": "Bugungi limit tugadi."}, status=429)
        a.used += 1
        a.save()
    body = json.dumps({"model": model, "messages": [{"role": "system", "content": SYSTEM + STYLES.get(style, "")}] + history}).encode()
    req = urllib.request.Request(base.rstrip("/") + "/chat/completions", body,
                                 {"Content-Type": "application/json", "Authorization": "Bearer " + key})
    try:
        with urllib.request.urlopen(req, timeout=90) as r:
            return JsonResponse({"text": json.load(r)["choices"][0]["message"]["content"]})
    except Exception:
        AiPlus.objects.filter(user=request.user, used__gt=0).update(used=a.used - 1)
        return JsonResponse({"error": "AI javob bermadi. Birozdan keyin urinib ko‘ring."}, status=502)


@login_required
def apk_alerts(request):
    """Menga kelgan va hali o'chirilmagan APK fayllar."""
    qs = (Message.objects.filter(room__members=request.user, filename__iendswith=".apk")
          .exclude(sender=request.user).exclude(hidden=request.user).select_related("sender")[:5])
    return JsonResponse({"items": [{"id": m.id, "from": m.sender.username, "name": m.filename,
                                    "url": reverse("room", args=[m.room_id])} for m in qs]})
