import json
import time
import uuid

from asgiref.sync import async_to_sync
from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncWebsocketConsumer
from channels.layers import get_channel_layer
from django.conf import settings
from django.contrib import messages
from django.contrib.auth.decorators import login_required
from django.contrib.auth.models import User
from django.db.models import F
from django.http import HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.views.decorators.http import require_POST

from . import privacy, push
from .consumers import broadcast
from .models import Davra, Message, Room
from .services import livekit_token


def can_join(user, d):
    if d.ended:
        return False
    if d.owner_id == user.id:
        return True
    if privacy.blocked(user, d.owner):
        return False
    return d.public or d.guests.filter(id=user.id).exists() or privacy.is_friend(d.owner, user)


@login_required
def davra_list(request):
    if request.method == "POST":
        Davra.objects.filter(owner=request.user, ended=False).update(ended=True)
        d = Davra.objects.create(owner=request.user, public=request.POST.get("who") == "all",
                                 title=request.POST.get("title", "").strip()[:80] or "Do‘stlar davrasi")
        return redirect("davra", did=d.id)
    rooms = [d for d in Davra.objects.filter(ended=False).select_related("owner").order_by("-created")[:100]
             if can_join(request.user, d)]
    return render(request, "davra_list.html", {"rooms": rooms})


@login_required
def davra(request, did):
    d = get_object_or_404(Davra.objects.select_related("owner"), id=did)
    if not can_join(request.user, d):
        return HttpResponse("Davra yopilgan yoki sizga ruxsat yo‘q", status=403)
    owner = d.owner_id == request.user.id
    return render(request, "davra.html", {"d": d, "owner": owner, "guests": d.guests.all() if owner else [],
                                          "sfu": bool(settings.LIVEKIT_URL and settings.LIVEKIT_API_KEY)})


@login_required
@require_POST
def davra_token(request, did):
    d = get_object_or_404(Davra, id=did)
    if not can_join(request.user, d) or not (settings.LIVEKIT_URL and settings.LIVEKIT_API_KEY):
        return JsonResponse({"error": "unavailable"}, status=404)
    publish = d.owner_id == request.user.id or d.guests.filter(id=request.user.id).exists()
    token = livekit_token(f"u{request.user.id}-{uuid.uuid4().hex[:6]}", request.user.username, f"davra-{d.id}", publish)
    return JsonResponse({"token": token, "url": settings.LIVEKIT_URL, "publish": publish})


@login_required
@require_POST
def davra_edit(request, did):
    """Tahrirlash faqat davrani ochgan odamda."""
    d = get_object_or_404(Davra, id=did, owner=request.user, ended=False)
    act = request.POST.get("act")
    u = User.objects.filter(username__iexact=request.POST.get("username", "").strip().lstrip("@")).exclude(id=d.owner_id).first()
    event = {}
    if act == "invite":
        if not u or privacy.blocked(request.user, u):
            messages.error(request, "Foydalanuvchi topilmadi")
        elif d.guests.count() >= Davra.MAX - 1:
            messages.error(request, "Davrada 20 kishilik joy to‘lgan")
        else:
            d.guests.add(u)
            if privacy.may_message(request.user, u):
                room = Room.objects.filter(is_group=False, members=request.user).filter(members=u).first()
                if not room:
                    room = Room.objects.create()
                    room.members.add(request.user, u)
                link = request.build_absolute_uri(f"/davra/{d.id}/")
                m = Message.objects.create(room=room, sender=request.user, text=f"👥 Sizni davraga taklif qilaman: {d.title}\n{link}")
                async_to_sync(broadcast)(m, request.user.username)
            push.notify(f"@{request.user.username} sizni davraga taklif qildi", f"/davra/{d.id}/", ids=[u.id])
            event = {"joined": u.username}
    elif act == "remove" and u:
        d.guests.remove(u)
        event = {"kick": u.username}
    elif act == "save":
        d.title = request.POST.get("title", "").strip()[:80] or d.title
        d.public = request.POST.get("who") == "all"
        d.comments_on = "comments" in request.POST
        d.save(update_fields=["title", "public", "comments_on"])
        event = {"reload": True}
    elif act == "end":
        d.ended = True
        d.save(update_fields=["ended"])
        event = {"ended": True}
    if event:
        async_to_sync(get_channel_layer().group_send)(f"davra_{d.id}", {"type": "davra.event", "data": event})
    return redirect("davra_list" if d.ended else "davra", **({} if d.ended else {"did": d.id}))


class DavraConsumer(AsyncWebsocketConsumer):
    async def connect(self):
        self.user = self.scope["user"]
        self.did = int(self.scope["url_route"]["kwargs"]["did"])
        self.last = 0
        if not self.user.is_authenticated or not await self.state():
            return await self.close()
        self.group = f"davra_{self.did}"
        await self.channel_layer.group_add(self.group, self.channel_name)
        await self.accept()

    async def disconnect(self, code):
        if hasattr(self, "group"):
            await self.channel_layer.group_discard(self.group, self.channel_name)

    @database_sync_to_async
    def state(self, like=False):
        d = Davra.objects.select_related("owner").filter(id=self.did).first()
        if not d or not can_join(self.user, d):
            return None
        if like:
            Davra.objects.filter(id=d.id).update(likes=F("likes") + 1)
            d.refresh_from_db(fields=["likes"])
        return {"on": d.comments_on, "likes": d.likes}

    async def receive(self, text_data=None, bytes_data=None):
        try:
            m = json.loads(text_data[:2000])
            text, like = str(m.get("text", "")).strip()[:300], bool(m.get("like"))
        except (ValueError, TypeError, AttributeError):
            return
        if time.monotonic() - self.last < 0.4 or not (text or like):
            return
        self.last = time.monotonic()
        s = await self.state(like)
        if not s:
            return
        if like:
            data = {"likes": s["likes"]}
        elif s["on"]:
            data = {"user": self.user.username, "text": text}
        else:
            return
        await self.channel_layer.group_send(self.group, {"type": "davra.event", "data": data})

    async def davra_event(self, e):
        await self.send(text_data=json.dumps(e["data"]))
