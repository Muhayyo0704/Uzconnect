"""Ixtiyoriy 4 raqamli qulf. Parol bilan kirilganda ochiq; 5 daqiqa faolsizlikdan keyin yopiladi."""
import time

from django.contrib import messages
from django.contrib.auth import logout
from django.contrib.auth.decorators import login_required
from django.contrib.auth.hashers import check_password, make_password
from django.contrib.auth.signals import user_logged_in
from django.db.models import F
from django.http import HttpResponse
from django.shortcuts import redirect, render
from django.views.decorators.http import require_POST

from .models import Profile

IDLE = 300
MAX_FAILS = 5
FREE = ("/pin/", "/static/", "/logout/", "/healthz", "/pay/", "/sw.js", "/manifest")


def locked(user, session):
    if not user.is_authenticated or not Profile.objects.filter(user_id=user.id).exclude(pin="").exists():
        return False
    return time.time() - session.get("pin_ok", 0) > IDLE


def _opened(sender, request, user, **kw):
    request.session["pin_ok"] = time.time()
    Profile.objects.filter(user=user).update(pin_fails=0)


user_logged_in.connect(_opened)


class PinMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if not request.path.startswith(FREE) and request.user.is_authenticated:
            if locked(request.user, request.session):
                if request.method == "GET" and "text/html" in request.headers.get("Accept", ""):
                    return redirect("/pin/?next=" + request.path)
                r = HttpResponse(status=403)
                r["X-Locked"] = "1"
                return r
            if time.time() - request.session.get("pin_ok", 0) > 30:
                request.session["pin_ok"] = time.time()
        return self.get_response(request)


@login_required
def unlock(request):
    p, _ = Profile.objects.get_or_create(user=request.user)
    nxt = request.GET.get("next", "/")
    if not nxt.startswith("/") or nxt.startswith("//") or "\\" in nxt:
        nxt = "/"
    error = ""
    if request.method == "POST":
        Profile.objects.filter(id=p.id).update(pin_fails=F("pin_fails") + 1)
        p.refresh_from_db(fields=["pin_fails"])
        if p.pin_fails <= MAX_FAILS and check_password(request.POST.get("pin", ""), p.pin):
            _opened(None, request, request.user)
            return redirect(nxt)
        if p.pin_fails >= MAX_FAILS:  # endi faqat parol bilan
            logout(request)
            return redirect("login")
        error = f"Kod noto‘g‘ri. {MAX_FAILS - p.pin_fails} ta urinish qoldi."
    return render(request, "pin.html", {"error": error})


@require_POST
def lock_now(request):
    request.session["pin_ok"] = 0
    return HttpResponse(status=204)


@login_required
@require_POST
def set_pin(request):
    pin = request.POST.get("pin", "")
    p, _ = Profile.objects.get_or_create(user=request.user)
    if p.pin and not check_password(request.POST.get("old", ""), p.pin):
        Profile.objects.filter(id=p.id).update(pin_fails=F("pin_fails") + 1)
        p.refresh_from_db(fields=["pin_fails"])
        if p.pin_fails >= MAX_FAILS:
            logout(request)
            return redirect("login")
        messages.error(request, "Eski kod noto‘g‘ri")
    elif "off" in request.POST:
        p.pin, p.pin_fails = "", 0
        p.save(update_fields=["pin", "pin_fails"])
        messages.success(request, "Kirish kodi o‘chirildi")
    elif len(pin) == 4 and pin.isascii() and pin.isdigit():
        p.pin, p.pin_fails = make_password(pin), 0
        p.save(update_fields=["pin", "pin_fails"])
        request.session["pin_ok"] = time.time()
        messages.success(request, "Kirish kodi yoqildi")
    else:
        messages.error(request, "Kod 4 ta raqam bo‘lsin")
    return redirect("settings")
