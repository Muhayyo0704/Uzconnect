"""Ro'yxatdan o'tish: shaxsiy ma'lumot + (pochta ulangan bo'lsa) 6 xonali kod. Kirish faqat login va parol bilan."""
import secrets
import time

from django import forms
from django.conf import settings
from django.contrib.auth import login
from django.contrib.auth.forms import UserCreationForm
from django.contrib.auth.hashers import check_password, make_password
from django.contrib.auth.models import User
from django.core.cache import cache
from django.core.mail import send_mail
from django.db import IntegrityError
from django.shortcuts import redirect, render
from django.utils import timezone
from django.utils.http import url_has_allowed_host_and_scheme

from .i18n import LANGS
from .models import Profile, Room
from .views import GENERAL

TTL, TRIES, MIN_AGE = 600, 5, 13


def mail_on():
    return bool(settings.EMAIL_HOST_USER and settings.EMAIL_HOST_PASSWORD)


class SignupForm(UserCreationForm):
    first_name = forms.CharField(max_length=50)
    last_name = forms.CharField(max_length=50)
    birth_year = forms.IntegerField()
    email = forms.EmailField(required=False)

    def clean_birth_year(self):
        y = self.cleaned_data["birth_year"]
        age = timezone.localdate().year - y
        if not MIN_AGE <= age <= 120:
            raise forms.ValidationError(f"Tug‘ilgan yilni to‘g‘ri kiriting. Yosh kamida {MIN_AGE} bo‘lsin.")
        return y

    def clean_email(self):
        e = self.cleaned_data["email"].strip().lower()
        if mail_on() and not e:
            raise forms.ValidationError("Gmail manzilingizni kiriting.")
        if e and User.objects.filter(email__iexact=e).exists():
            raise forms.ValidationError("Bu pochta bilan akkaunt bor.")
        return e


def finish(request, d, nxt):
    user = User.objects.create(username=d["username"], password=d["password"], email=d["email"],
                               first_name=d["first_name"], last_name=d["last_name"])
    Profile.objects.create(user=user, birth_year=d["birth_year"],
                           lang=request.lang if request.lang in LANGS else "uz")
    general, _ = Room.objects.get_or_create(name=GENERAL, is_group=True)
    general.members.add(user)
    login(request, user, backend="django.contrib.auth.backends.ModelBackend")
    if nxt and url_has_allowed_host_and_scheme(nxt, allowed_hosts={request.get_host()}):
        return redirect(nxt)
    return redirect("home")


def allowed(key, limit, seconds):
    cache.add(key, 0, seconds)
    return cache.incr(key) <= limit


def register(request):
    form = SignupForm(request.POST or None)
    error = ""
    if request.method == "POST" and form.is_valid():
        c = form.cleaned_data
        d = {k: c[k] for k in ("username", "email", "first_name", "last_name", "birth_year")}
        d["password"] = make_password(c["password1"])
        nxt = request.GET.get("next", "")
        if not mail_on():
            return finish(request, d, nxt)
        ip = request.META.get("HTTP_X_FORWARDED_FOR", request.META.get("REMOTE_ADDR", "")).split(",")[-1].strip()
        if not (allowed("mail:" + d["email"], 3, TTL) and allowed("mailip:" + ip, 10, 3600)):
            error = "Juda ko‘p urinish. Birozdan keyin qayta urining."
        else:
            code = f"{secrets.randbelow(10 ** 6):06d}"
            try:
                send_mail("UzConnect tasdiqlash kodi", f"Kodingiz: {code}\nKod 10 daqiqa amal qiladi.", None, [d["email"]])
            except Exception:
                error = "Kod yuborilmadi. Pochta manzilini tekshiring yoki keyinroq urining."
            else:
                request.session["signup"] = {"d": d, "code": make_password(code), "at": time.time(), "tries": 0, "next": nxt}
                return redirect("register_code")
    return render(request, "register.html", {"form": form, "error": error, "mail": mail_on()})


def register_code(request):
    s = request.session.get("signup")
    if not s or time.time() - s["at"] > TTL or s["tries"] >= TRIES:
        request.session.pop("signup", None)
        return redirect("register")
    error = ""
    if request.method == "POST":
        s["tries"] += 1
        request.session["signup"] = s
        if check_password(request.POST.get("code", "").strip(), s["code"]):
            request.session.pop("signup")
            try:
                return finish(request, s["d"], s["next"])
            except IntegrityError:  # shu orada login band bo'lib qolgan
                return redirect("register")
        error = "Kod noto‘g‘ri."
    return render(request, "register_code.html", {"error": error, "email": s["d"]["email"]})
