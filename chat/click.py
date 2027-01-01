"""Click SHOP API: to'lov havolasi va Prepare/Complete so'rovlari."""
import hashlib
import hmac
import os
from urllib.parse import urlencode

from django.contrib import messages
from django.contrib.auth.decorators import login_required
from django.http import JsonResponse
from django.shortcuts import redirect
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_POST

from .plans import PLANS, amount
from .models import Order, Video, activate_order

KEYS = ("CLICK_SERVICE_ID", "CLICK_MERCHANT_ID", "CLICK_SECRET_KEY")
for _k in KEYS:  # ortiqcha bo'sh joy va qo'shtirnoq imzoni buzmasin
    if _k in os.environ:
        os.environ[_k] = os.environ[_k].strip().strip("\"'").strip()


def enabled():
    return all(os.environ.get(k) for k in KEYS)


@login_required
@require_POST
def pay(request):
    kind = request.POST.get("kind")
    video = None
    if kind == "ad":
        video = Video.objects.defer("data").filter(user=request.user, id=request.POST.get("video") or 0).first()
    if not enabled() or (kind != "ad" and kind not in PLANS) or (kind == "ad" and not video):
        messages.error(request, "To'lov turini (reklama uchun videoni ham) tanlang")
        return redirect("settings")
    o = Order.objects.create(user=request.user, kind=kind, video=video,
                             amount=amount(kind))
    return redirect("https://my.click.uz/services/pay?" + urlencode({
        "service_id": os.environ["CLICK_SERVICE_ID"], "merchant_id": os.environ["CLICK_MERCHANT_ID"],
        "amount": o.amount, "transaction_param": o.id,
        "return_url": request.build_absolute_uri("/settings/")}))


@csrf_exempt
@require_POST
def callback(request):
    p = request.POST
    action = p.get("action", "")
    base = {"click_trans_id": p.get("click_trans_id"), "merchant_trans_id": p.get("merchant_trans_id")}

    def answer(code, note, **extra):
        return JsonResponse(dict(base, error=code, error_note=note, **extra))

    if not enabled():
        return answer(-8, "disabled")
    raw = "".join([p.get("click_trans_id", ""), p.get("service_id", ""), os.environ["CLICK_SECRET_KEY"],
                   p.get("merchant_trans_id", ""), p.get("merchant_prepare_id", "") if action == "1" else "",
                   p.get("amount", ""), action, p.get("sign_time", "")])
    if not hmac.compare_digest(hashlib.md5(raw.encode()).hexdigest(), p.get("sign_string", "")) \
            or p.get("service_id") != os.environ["CLICK_SERVICE_ID"]:
        return answer(-1, "SIGN CHECK FAILED")
    if action not in ("0", "1"):
        return answer(-3, "Action not found")
    oid = p.get("merchant_trans_id", "")
    o = Order.objects.defer("receipt").filter(id=int(oid)).first() if oid.isdecimal() else None
    if not o or not o.amount:
        return answer(-5, "Order not found")
    try:
        same = float(p.get("amount", "")) == o.amount
    except ValueError:
        same = False
    if not same:
        return answer(-2, "Incorrect amount")
    if o.approved:
        return answer(-4, "Already paid")
    if o.cancelled:
        return answer(-9, "Cancelled")
    if action == "0":
        o.click_id = int(p["click_trans_id"])
        o.save(update_fields=["click_id"])
        return answer(0, "Success", merchant_prepare_id=o.id)
    if p.get("merchant_prepare_id") != str(o.id) or str(o.click_id) != p.get("click_trans_id"):
        return answer(-6, "Transaction not found")
    if p.get("error", "0") != "0":
        o.cancelled = True
        o.save(update_fields=["cancelled"])
        return answer(-9, "Cancelled")
    activate_order(o.id)
    return answer(0, "Success", merchant_confirm_id=o.id)
