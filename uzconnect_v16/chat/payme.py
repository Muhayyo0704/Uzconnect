"""Payme Merchant API: to'lov havolasi va JSON-RPC so'rovlari."""
import base64
import hmac
import json
import os
import time
from datetime import timedelta

from django.contrib import messages
from django.contrib.auth.decorators import login_required
from django.db import transaction
from django.http import JsonResponse
from django.shortcuts import redirect
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_POST

from .models import Order, Profile, Video, activate_order

KEYS = ("PAYME_MERCHANT_ID", "PAYME_KEY", "USD_RATE")
USD = {"month": 10, "year": 100, "ad": 1}
TIMEOUT = 43_200_000  # 12 soat, ms


def enabled():
    return all(os.environ.get(k) for k in KEYS)


@login_required
@require_POST
def pay(request):
    kind, video = request.POST.get("kind"), None
    if kind == "ad":
        video = Video.objects.defer("data").filter(user=request.user, id=request.POST.get("video") or 0).first()
    if not enabled() or kind not in USD or (kind == "ad" and not video):
        messages.error(request, "To'lov turini (reklama uchun videoni ham) tanlang")
        return redirect("settings")
    o = Order.objects.create(user=request.user, kind=kind, video=video, amount=USD[kind] * int(os.environ["USD_RATE"]))
    raw = f"m={os.environ['PAYME_MERCHANT_ID']};ac.order_id={o.id};a={o.amount * 100};c={request.build_absolute_uri('/settings/')}"
    host = os.environ.get("PAYME_CHECKOUT", "https://checkout.paycom.uz")
    return redirect(host + "/" + base64.b64encode(raw.encode()).decode())


class Err(Exception):
    def __init__(self, code, text, data=None):
        self.body = {"code": code, "message": {"uz": text, "ru": text, "en": text}, "data": data}


def now():
    return int(time.time() * 1000)


def state(o):
    if o.cancelled:
        return -2 if o.perform_time else -1
    return 2 if o.perform_time else 1


def info(o):
    return {"create_time": o.payme_time, "perform_time": o.perform_time, "cancel_time": o.cancel_time,
            "transaction": str(o.id), "state": state(o), "reason": o.reason}


def order_for(p):
    oid = str((p.get("account") or {}).get("order_id", ""))
    o = Order.objects.select_for_update().defer("receipt").filter(id=int(oid)).first() if oid.isdecimal() else None
    if not o or not o.amount or o.cancelled or o.approved:
        raise Err(-31050, "Buyurtma topilmadi yoki yopilgan", "order_id")
    if p.get("amount") != o.amount * 100:
        raise Err(-31001, "Summa noto'g'ri")
    return o


def cancel(o, reason):
    if o.cancelled:
        return
    if o.approved and o.kind != "ad":  # pul qaytarilsa premium muddati ham qaytadi
        p = Profile.objects.filter(user_id=o.user_id).first()
        if p and p.premium_until:
            p.premium_until -= timedelta(days=30 if o.kind == "month" else 365)
            p.save(update_fields=["premium_until"])
    o.cancelled, o.cancel_time, o.reason, o.approved = True, now(), reason, None
    o.save(update_fields=["cancelled", "cancel_time", "reason", "approved"])


def handle(method, p):
    if method == "CheckPerformTransaction":
        order_for(p)
        return {"allow": True}
    if method == "GetStatement":
        qs = Order.objects.defer("receipt").exclude(payme_id="").filter(payme_time__range=(p["from"], p["to"])).order_by("payme_time")
        return {"transactions": [dict(info(o), id=o.payme_id, time=o.payme_time, amount=o.amount * 100,
                                      account={"order_id": str(o.id)}) for o in qs]}
    if method not in ("CreateTransaction", "PerformTransaction", "CancelTransaction", "CheckTransaction"):
        raise Err(-32601, "Metod topilmadi")
    o = Order.objects.select_for_update().defer("receipt").filter(payme_id=str(p.get("id", "")) or "-").first()
    if method == "CreateTransaction":
        if not o:
            o = order_for(p)
            if o.payme_id:
                raise Err(-31099, "Buyurtma boshqa to'lovni kutyapti", "order_id")
            o.payme_id, o.payme_time = str(p["id"]), now()
            o.save(update_fields=["payme_id", "payme_time"])
        if state(o) != 1:
            raise Err(-31008, "Amalni bajarib bo'lmaydi")
        return {"create_time": o.payme_time, "transaction": str(o.id), "state": 1}
    if not o:
        raise Err(-31003, "Tranzaksiya topilmadi")
    if method == "PerformTransaction":
        if state(o) == 1:
            if now() - o.payme_time > TIMEOUT:
                cancel(o, 4)
                return Err(-31008, "Muddat tugagan")
            o.perform_time = now()
            o.save(update_fields=["perform_time"])
            activate_order(o.id)
        if state(o) != 2:
            raise Err(-31008, "Amalni bajarib bo'lmaydi")
        return {"transaction": str(o.id), "perform_time": o.perform_time, "state": 2}
    if method == "CancelTransaction":
        cancel(o, p.get("reason"))
        return {"transaction": str(o.id), "cancel_time": o.cancel_time, "state": state(o)}
    return info(o)


@csrf_exempt
@require_POST
def callback(request):
    rid = None
    try:
        body = json.loads(request.body)
        rid = body.get("id")
        good = "Basic " + base64.b64encode(("Paycom:" + os.environ.get("PAYME_KEY", "")).encode()).decode()
        if not enabled() or not hmac.compare_digest(request.headers.get("Authorization", "").encode(), good.encode()):
            raise Err(-32504, "Ruxsat yo'q")
        with transaction.atomic():
            result = handle(body.get("method"), body.get("params") or {})
        if isinstance(result, Err):
            raise result
        return JsonResponse({"id": rid, "result": result})
    except Err as e:
        return JsonResponse({"id": rid, "error": e.body})
    except (ValueError, KeyError, TypeError, AttributeError):
        return JsonResponse({"id": rid, "error": Err(-32600, "Noto'g'ri so'rov").body})
