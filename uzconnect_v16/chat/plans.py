"""Barcha pullik tariflar (narxlar so'mda). Narxni faqat shu yerda o'zgartiring."""
from datetime import timedelta

from django.utils import timezone

# kod: (nomi, narx, kun, turi, AI kunlik limit)
PLANS = {
    "month": ("Premium, 1 oy", 99_000, 30, "premium", 0),
    "year": ("Premium, 1 yil", 990_000, 365, "premium", 0),
    "pmon": ("Pro Biznes, 1 oy", 199_000, 30, "pro", 0),
    "pyear": ("Pro Biznes, 1 yil", 1_990_000, 365, "pro", 0),
    "ai1": ("AI Start, 1 oy", 29_000, 30, "ai", 30),
    "ai2": ("AI Standard, 1 oy", 59_000, 30, "ai", 100),
    "ai3": ("AI Pro, 1 oy", 149_000, 30, "ai", 300),
}
AD_PRICE = 13_000


def amount(kind):
    return PLANS[kind][1] if kind in PLANS else AD_PRICE


def grant(o, sign=1):
    """sign=1: tarifni yoqadi; sign=-1: pul qaytarilganda muddatni ayiradi."""
    from .models import AiPlus, Profile
    if o.kind not in PLANS:
        return
    _, _, days, tier, daily = PLANS[o.kind]
    now, delta = timezone.now(), timedelta(days=days * sign)
    move = lambda cur: (max(cur or now, now) if sign > 0 else (cur or now)) + delta
    if tier == "ai":
        a, _ = AiPlus.objects.get_or_create(user=o.user)
        a.until = move(a.until)
        if sign > 0:
            a.daily = daily
        a.save(update_fields=["until", "daily"])
    else:
        p, _ = Profile.objects.get_or_create(user=o.user)
        p.premium_until = move(p.premium_until)
        if tier == "pro":
            p.pro_until = move(p.pro_until)
        p.save(update_fields=["premium_until", "pro_until"])
