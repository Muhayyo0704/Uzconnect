from django.contrib import admin
from .models import Room, Message, Story, Live, Profile, Video, Friend
admin.site.register(Friend)
admin.site.register(Room)
admin.site.register(Message)
admin.site.register(Story)
admin.site.register(Live)
admin.site.register(Profile)
admin.site.register(Video)

import base64
from datetime import timedelta
from django.utils import timezone
from django.utils.html import format_html
from .models import Order, Profile


@admin.action(description="To'lovni tasdiqlash (bankda pul tushganini tekshiring)")
def approve(modeladmin, request, qs):
    for o in qs.filter(approved__isnull=True):
        now = timezone.now()
        if o.kind != "ad":
            p, _ = Profile.objects.get_or_create(user=o.user)
            p.premium_until = max(p.premium_until or now, now) + timedelta(days=30 if o.kind == "month" else 365)
            p.save(update_fields=["premium_until"])
        o.approved = now
        o.save(update_fields=["approved"])


@admin.register(Order)
class OrderAdmin(admin.ModelAdmin):
    list_display = ("user", "kind", "amount", "created", "approved", "cancelled")
    readonly_fields = ("chek", "approved")
    actions = [approve]

    def chek(self, o):
        return format_html('<img width="220" src="data:{};base64,{}">', o.receipt_type, base64.b64encode(bytes(o.receipt)).decode())


from . import push
from .models import Bot, PushAd

admin.site.register(Bot)


@admin.action(description="To'lov tushdi: reklamani push qilib yuborish")
def send_ad(modeladmin, request, qs):
    ids = list(Profile.objects.filter(ads=True).values_list("user_id", flat=True))
    for ad in qs.filter(sent__isnull=True):
        push.notify("📢 Reklama: " + ad.text, ad.link or "/", ids=ids)
        ad.sent = timezone.now()
        ad.save(update_fields=["sent"])


@admin.register(PushAd)
class PushAdAdmin(admin.ModelAdmin):
    list_display = ("user", "text", "link", "created", "sent")
    actions = [send_ad]


from .extra import give_strike
from .models import LiveReport, Strike


@admin.action(description="Yalang'ochlik tasdiqlandi: jazo berish (30 kun; 3-marta akkaunt bloklanadi)")
def punish(modeladmin, request, qs):
    for r in qs.select_related("live__host"):
        give_strike(r.live)


@admin.register(LiveReport)
class LiveReportAdmin(admin.ModelAdmin):
    list_display = ("live", "host", "user", "created")
    actions = [punish]

    def host(self, r):
        return r.live.host


@admin.register(Strike)
class StrikeAdmin(admin.ModelAdmin):
    list_display = ("user", "live", "created")
