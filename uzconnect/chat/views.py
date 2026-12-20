import re
from datetime import timedelta

from asgiref.sync import async_to_sync
from django.contrib.auth import get_user_model, login
from django.contrib.auth.decorators import login_required
from django.contrib.auth.forms import UserCreationForm
from django.db.models import Count
from django.http import HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.templatetags.static import static
from django.urls import reverse
from django.utils import timezone
from django.views.decorators.http import require_POST

from .models import Attachment, Live, Message, ReadState, Room, Story, StoryView
from .services import broadcast

User = get_user_model()
GENERAL = "🌍 Umumiy chat"
ALLOWED_IMAGES = {"image/jpeg", "image/png", "image/gif", "image/webp"}
ALLOWED_VIDEOS = {"video/mp4", "video/webm", "video/quicktime"}


# ---------------- Chatlar ----------------
@login_required
def home(request, room_id=None):
    rooms = request.user.rooms.all()
    current, msgs, title, peer = None, [], "", None
    if room_id:
        current = get_object_or_404(rooms, id=room_id)
        title = current.title_for(request.user)
        msgs = list(current.messages.select_related("sender").order_by("-created")[:100])[::-1]
        last = current.messages.order_by("-id").values_list("id", flat=True).first() or 0
        ReadState.objects.update_or_create(user=request.user, room=current, defaults={"last_read": last})
        if not current.is_group:
            other = current.members.exclude(id=request.user.id).first()
            peer = {"id": other.id, "name": other.username} if other else None
    read = dict(ReadState.objects.filter(user=request.user).values_list("room_id", "last_read"))
    items = []
    for r in rooms:
        unread = r.messages.filter(id__gt=read.get(r.id, 0)).exclude(sender=request.user).count()
        items.append({"room": r, "title": r.title_for(request.user), "unread": unread,
                      "last": r.messages.select_related("sender").last()})
    items.sort(key=lambda i: i["last"].created if i["last"] else i["room"].created, reverse=True)
    return render(request, "chat.html", {"items": items, "current": current, "msgs": msgs,
                                         "title": title, "peer": peer})


@login_required
def users(request):
    q = request.GET.get("q", "").strip()
    qs = User.objects.filter(username__icontains=q).exclude(id=request.user.id)[:8] if q else []
    return JsonResponse({"users": [u.username for u in qs]})


@login_required
@require_POST
def dm(request, username):
    other = get_object_or_404(User, username=username)
    room = None
    if other != request.user:
        room = (Room.objects.filter(is_group=False, members=request.user).filter(members=other).first())
        if not room:
            room = Room.objects.create()
            room.members.add(request.user, other)
    return JsonResponse({"url": reverse("room", args=[room.id]) if room else "/"})


@login_required
@require_POST
def group(request):
    name = request.POST.get("name", "").strip()[:80]
    if not name:
        return redirect("home")
    room = Room.objects.create(name="👥 " + name, is_group=True)
    names = [n.strip() for n in request.POST.get("members", "").split(",") if n.strip()]
    room.members.add(request.user, *User.objects.filter(username__in=names))
    return redirect("room", room_id=room.id)


def register(request):
    form = UserCreationForm(request.POST or None)
    if request.method == "POST" and form.is_valid():
        user = form.save()
        general, _ = Room.objects.get_or_create(name=GENERAL, is_group=True)
        general.members.add(user)
        login(request, user)
        return redirect("home")
    return render(request, "register.html", {"form": form})


@login_required
@require_POST
def upload(request, room_id):
    room = get_object_or_404(request.user.rooms, id=room_id)
    f = request.FILES.get("image")
    if not f or f.content_type not in ALLOWED_IMAGES or f.size > 5 * 1024 * 1024:
        return JsonResponse({"error": "bad image"}, status=400)
    m = Message.objects.create(room=room, sender=request.user, has_image=True,
                               text=request.POST.get("text", "").strip()[:500])
    Attachment.objects.create(message=m, data=f.read(), content_type=f.content_type)
    async_to_sync(broadcast)(m, request.user.username)
    return JsonResponse({"ok": True})


def _ranged(request, data, ctype):
    """Safari/iOS video uchun Range (qisman yuklash) qo'llab-quvvatlanadi."""
    size, rng = len(data), request.headers.get("Range", "")
    m = re.match(r"bytes=(\d*)-(\d*)$", rng)
    if m and (m.group(1) or m.group(2)):
        a, b = m.groups()
        start, end = (max(size - int(b), 0), size - 1) if not a else (int(a), int(b) if b else size - 1)
        end = min(end, size - 1)
        if start > end:
            resp = HttpResponse(status=416)
            resp["Content-Range"] = f"bytes */{size}"
            return resp
        resp = HttpResponse(data[start:end + 1], status=206, content_type=ctype)
        resp["Content-Range"] = f"bytes {start}-{end}/{size}"
    else:
        resp = HttpResponse(data, content_type=ctype)
    resp["Accept-Ranges"] = "bytes"
    resp["Cache-Control"] = "private, max-age=3600"
    resp["X-Content-Type-Options"] = "nosniff"
    return resp


@login_required
def img(request, mid):
    m = get_object_or_404(Message, id=mid, has_image=True, room__members=request.user)
    return _ranged(request, bytes(m.attachment.data), m.attachment.content_type)


# ---------------- Hikoyalar ----------------
def contact_ids(user):
    """Hikoyalarni ko'ra oladiganlar: umumiy chatdan tashqari biror xonada birga bo'lganlar."""
    rooms = user.rooms.exclude(name=GENERAL, is_group=True)
    ids = set(User.objects.filter(rooms__in=rooms).values_list("id", flat=True))
    ids.add(user.id)
    return ids


def _fresh():
    return timezone.now() - timedelta(hours=24)


@login_required
def stories(request):
    me = request.user
    items = list(Story.objects.filter(created__gte=_fresh(), user_id__in=contact_ids(me))
                 .defer("data").select_related("user").annotate(nviews=Count("views")).order_by("created"))
    seen = set(StoryView.objects.filter(viewer=me, story_id__in=[s.id for s in items])
               .values_list("story_id", flat=True))
    groups = {}
    for s in items:
        g = groups.setdefault(s.user_id, {"id": s.user_id, "name": s.user.username,
                                          "me": s.user_id == me.id, "items": []})
        g["items"].append({"id": s.id, "kind": s.kind, "caption": s.caption,
                           "ts": int(s.created.timestamp()), "seen": s.id in seen or s.user_id == me.id,
                           "views": s.nviews if s.user_id == me.id else None})
    out = list(groups.values())
    for g in out:
        g["unseen"] = any(not i["seen"] for i in g["items"])
        g["last"] = g["items"][-1]["ts"]
    out.sort(key=lambda g: (not g["me"], not g["unseen"], -g["last"]))
    return JsonResponse({"groups": out})


@login_required
@require_POST
def story_upload(request):
    f = request.FILES.get("media")
    if not f:
        return JsonResponse({"error": "no file"}, status=400)
    if f.content_type in ALLOWED_IMAGES and f.size <= 8 * 1024 * 1024:
        kind = "image"
    elif f.content_type in ALLOWED_VIDEOS and f.size <= 25 * 1024 * 1024:
        kind = "video"
    else:
        return JsonResponse({"error": "bad file"}, status=400)
    Story.objects.create(user=request.user, kind=kind, data=f.read(), content_type=f.content_type,
                         caption=request.POST.get("caption", "").strip()[:200])
    return JsonResponse({"ok": True})


def _visible_story(user, sid):
    s = get_object_or_404(Story.objects.defer("data"), id=sid, created__gte=_fresh())
    if s.user_id != user.id and s.user_id not in contact_ids(user):
        return None
    return s


@login_required
def story_media(request, sid):
    if not _visible_story(request.user, sid):
        return HttpResponse(status=404)
    s = Story.objects.get(id=sid)
    return _ranged(request, bytes(s.data), s.content_type)


@login_required
@require_POST
def story_seen(request, sid):
    s = _visible_story(request.user, sid)
    if s and s.user_id != request.user.id:
        StoryView.objects.get_or_create(story=s, viewer=request.user)
    return JsonResponse({"ok": bool(s)})


@login_required
@require_POST
def story_delete(request, sid):
    Story.objects.filter(id=sid, user=request.user).delete()
    return JsonResponse({"ok": True})


# ---------------- Jonli efir ----------------
@login_required
def live_list(request):
    lives = (Live.objects.filter(ended__isnull=True, connected=True, started__gte=timezone.now() - timedelta(hours=12))
             .select_related("host").order_by("-started"))
    return render(request, "live_list.html", {"lives": lives})


@login_required
@require_POST
def live_start(request):
    title = request.POST.get("title", "").strip()[:80] or f"{request.user.username} efirda"
    Live.objects.filter(host=request.user, ended__isnull=True).update(ended=timezone.now(), connected=False)
    live = Live.objects.create(host=request.user, title=title)
    return redirect("live_room", live_id=live.id)


@login_required
def live_room(request, live_id):
    live = get_object_or_404(Live.objects.select_related("host"), id=live_id)
    if live.ended:
        return redirect("live_list")
    return render(request, "live_room.html", {"live": live, "is_host": live.host_id == request.user.id})


# ---------------- PWA (telefonga "ilova" sifatida o'rnatish) ----------------
def manifest(request):
    icons = [{"src": static(f"icons/icon-{n}.png"), "sizes": f"{n}x{n}", "type": "image/png",
              "purpose": "any maskable"} for n in (192, 512)]
    return JsonResponse({
        "name": "UzConnect", "short_name": "UzConnect", "start_url": "/", "scope": "/",
        "display": "standalone", "background_color": "#0c0918", "theme_color": "#0c0918",
        "description": "Chat, hikoyalar, jonli efir va qo'ng'iroqlar", "icons": icons,
    }, content_type="application/manifest+json")


def service_worker(request):
    js = ("self.addEventListener('install',()=>self.skipWaiting());"
          "self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));"
          "self.addEventListener('fetch',()=>{});")
    resp = HttpResponse(js, content_type="application/javascript")
    resp["Cache-Control"] = "no-cache"
    return resp
