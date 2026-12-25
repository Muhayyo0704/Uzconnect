import json
import re
import uuid
from datetime import timedelta
from xml.sax.saxutils import escape

from asgiref.sync import async_to_sync
from django.conf import settings
from django.contrib.auth import get_user_model, login
from django.contrib.auth.decorators import login_required
from django.contrib.auth.forms import UserCreationForm
from django.contrib.auth.views import PasswordChangeView
from django.db.models import Count, Q
from django.http import HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.templatetags.static import static
from django.urls import reverse, reverse_lazy
from django.utils import timezone
from django.utils.http import url_has_allowed_host_and_scheme
from django.views.decorators.http import require_POST

from .i18n import LANGS, texts
from .models import (Attachment, Live, Message, Profile, ReadState, Room, Story, StoryView,
                     Video, VideoComment, VideoLike)
from .services import GENERAL, broadcast, can_watch, contact_ids, get_profile, livekit_token

User = get_user_model()
ALLOWED_IMAGES = {"image/jpeg", "image/png", "image/gif", "image/webp"}
ALLOWED_VIDEOS = {"video/mp4", "video/webm", "video/quicktime"}


def healthz(request):
    """Render tekshiruvi uchun: sayt tirik ekanini bildiradi (kirish talab qilinmaydi)."""
    return HttpResponse("ok", content_type="text/plain")


# ---------------- Chatlar ----------------
@login_required
def home(request, room_id=None):
    me, T = request.user, texts(request.lang)
    rooms = me.rooms.all()
    current, msgs, title, peer = None, [], "", None
    if room_id:
        current = get_object_or_404(rooms, id=room_id)
        msgs = list(current.messages.select_related("sender").order_by("-created")[:100])[::-1]
        last = current.messages.order_by("-id").values_list("id", flat=True).first() or 0
        ReadState.objects.update_or_create(user=me, room=current, defaults={"last_read": last})
    read = dict(ReadState.objects.filter(user=me).values_list("room_id", "last_read"))
    items = []
    for r in rooms:
        if r.is_group:
            t = T["general"] if r.name == GENERAL else r.name
            av, pid = reverse("avatar_room", args=[r.id]), None
        else:
            o = r.members.exclude(id=me.id).first() or me
            t, av, pid = o.username, reverse("avatar", args=[o.id]), o.id
        items.append({"room": r, "title": t, "av": av, "peer_id": pid, "last": r.messages.select_related("sender").last(),
                      "unread": r.messages.filter(id__gt=read.get(r.id, 0)).exclude(sender=me).count()})
        if current and r.id == current.id:
            title = t
            if pid and pid != me.id:
                peer = {"id": pid, "name": t}
            cur_av = av
    items.sort(key=lambda i: i["last"].created if i["last"] else i["room"].created, reverse=True)
    return render(request, "chat.html", {"items": items, "current": current, "msgs": msgs, "title": title,
                                         "peer": peer, "cur_av": cur_av if current else ""})


@login_required
def users(request):
    q = request.GET.get("q", "").strip().lstrip("@")
    qs = User.objects.filter(username__icontains=q).exclude(id=request.user.id)[:8] if q else []
    return JsonResponse({"users": [{"id": u.id, "name": u.username} for u in qs]})


@login_required
@require_POST
def dm(request, username):
    other = get_object_or_404(User, username=username)
    room = None
    if other != request.user:
        room = Room.objects.filter(is_group=False, members=request.user).filter(members=other).first()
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
        lang = request.lang if request.lang in LANGS else "uz"
        Profile.objects.create(user=user, lang=lang)
        general, _ = Room.objects.get_or_create(name=GENERAL, is_group=True)
        general.members.add(user)
        login(request, user)
        return redirect("home")
    return render(request, "register.html", {"form": form})


def set_lang(request, code):
    """Kirishdan oldin (cookie) yoki sozlamalardan tilni almashtirish."""
    nxt = request.META.get("HTTP_REFERER") or "/"
    if not url_has_allowed_host_and_scheme(nxt, allowed_hosts={request.get_host()}):
        nxt = "/"
    resp = redirect(nxt)
    if code in LANGS:
        if request.user.is_authenticated:
            Profile.objects.filter(user=request.user).update(lang=code)
        resp.set_cookie("lang", code, max_age=365 * 86400, samesite="Lax")
    return resp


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
    """Safari/iOS videoni ijro etishi uchun Range (qisman yuklash) qo'llab-quvvatlanadi."""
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


# ---------------- Profil, rasm, onlayn holat ----------------
def _letter(text):
    for ch in text:
        if ch.isalnum():
            return ch.upper()
    return "?"


def _svg_avatar(letter, seed):
    h = (seed * 47) % 360
    svg = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs>'
           '<linearGradient id="g" x1="0" y1="0" x2="1" y2="1">'
           f'<stop offset="0" stop-color="hsl({h},78%,62%)"/><stop offset="1" stop-color="hsl({(h + 48) % 360},85%,52%)"/>'
           '</linearGradient></defs><rect width="100" height="100" fill="url(#g)"/>'
           '<text x="50" y="50" dy=".35em" text-anchor="middle" font-family="system-ui,sans-serif" '
           f'font-size="46" font-weight="800" fill="#fff">{escape(letter)}</text></svg>')
    resp = HttpResponse(svg, content_type="image/svg+xml")
    resp["Cache-Control"] = "private, max-age=3600"
    return resp


@login_required
def avatar(request, uid):
    u = get_object_or_404(User, id=uid)
    p = Profile.objects.defer("avatar").filter(user=u).first()
    if p and p.avatar_type:
        etag = f'"a{uid}-{p.avatar_v}"'
        if request.headers.get("If-None-Match") == etag:
            resp = HttpResponse(status=304)
        else:
            data = Profile.objects.filter(id=p.id).values_list("avatar", flat=True).first()
            resp = HttpResponse(bytes(data), content_type=p.avatar_type)
        resp["ETag"] = etag
        resp["Cache-Control"] = "private, max-age=120"
        return resp
    return _svg_avatar(_letter(u.username), u.id)


@login_required
def avatar_room(request, rid):
    r = get_object_or_404(request.user.rooms, id=rid)
    return _svg_avatar(_letter(r.name), rid + 3)


@login_required
@require_POST
def avatar_upload(request):
    f = request.FILES.get("avatar")
    if not f or f.content_type not in ALLOWED_IMAGES or f.size > 1536 * 1024:
        return JsonResponse({"error": "bad"}, status=400)
    p = request.profile
    Profile.objects.filter(user=request.user).update(avatar=f.read(), avatar_type=f.content_type, avatar_v=p.avatar_v + 1)
    return JsonResponse({"ok": True})


@login_required
@require_POST
def avatar_delete(request):
    p = request.profile
    Profile.objects.filter(user=request.user).update(avatar=None, avatar_type="", avatar_v=p.avatar_v + 1)
    return JsonResponse({"ok": True})


@login_required
def profile(request, username):
    u = get_object_or_404(User, username=username)
    p = get_profile(u)
    vids = list(Video.objects.filter(user=u).defer("data").annotate(nl=Count("likes")).order_by("-created")[:60])
    live = Live.objects.filter(host=u, ended__isnull=True, connected=True).first()
    if live and not can_watch(request.user, live):
        live = None
    return render(request, "profile.html", {"u": u, "p": p, "vids": vids, "live": live, "mine": u.id == request.user.id})


def _fmt_ts(dt):
    return int(dt.timestamp()) if dt else None


@login_required
def presence(request):
    """Onlayn holat. Maxfiylik: egasining sozlamasi va ko'ruvchining o'z sozlamasi hisobga olinadi."""
    ids = [int(x) for x in request.GET.get("ids", "").split(",") if x.isdigit()][:60]
    out = {}
    if request.profile.online_visibility == "nobody":
        return JsonResponse({"p": out})
    friends, now = contact_ids(request.user), timezone.now()
    for p in Profile.objects.defer("avatar").filter(user_id__in=ids):
        vis = p.online_visibility
        if p.user_id != request.user.id and (vis == "nobody" or (vis == "friends" and p.user_id not in friends)):
            continue
        out[p.user_id] = {"online": bool(p.online_until and p.online_until > now), "seen": _fmt_ts(p.last_seen)}
    return JsonResponse({"p": out})


# ---------------- Sozlamalar ----------------
SETTING_RULES = {"lang": set(LANGS), "theme": {"auto", "light", "dark"}, "live_audience": {"all", "friends"},
                 "online_visibility": {"all", "friends", "nobody"}}


@login_required
def settings_page(request):
    return render(request, "settings.html", {"prof": request.profile})


@login_required
@require_POST
def settings_save(request):
    try:
        d = json.loads(request.body)
        key, val = d["key"], d["value"]
    except (ValueError, KeyError, TypeError):
        return JsonResponse({"error": "bad"}, status=400)
    q = Profile.objects.filter(user=request.user)
    if key in SETTING_RULES and val in SETTING_RULES[key]:
        q.update(**{key: val})
    elif key == "allow_calls":
        q.update(allow_calls=bool(val))
    elif key == "bio":
        q.update(bio=str(val).strip()[:160])
    else:
        return JsonResponse({"error": "bad"}, status=400)
    return JsonResponse({"ok": True})


class PasswordView(PasswordChangeView):
    template_name = "password.html"
    success_url = reverse_lazy("settings")


# ---------------- Hikoyalar ----------------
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


# ---------------- Videolar (Reels) ----------------
@login_required
def videos(request):
    qs = Video.objects.defer("data").select_related("user").annotate(
        nl=Count("likes", distinct=True), nc=Count("comments", distinct=True))
    who = request.GET.get("u", "")
    if who:
        qs = qs.filter(user__username=who)
    items = list(qs.order_by("-created")[:40])
    liked = set(VideoLike.objects.filter(user=request.user, video_id__in=[v.id for v in items])
                .values_list("video_id", flat=True))
    for v in items:
        v.liked = v.id in liked
    return render(request, "videos.html", {"items": items, "who": who})


@login_required
@require_POST
def video_upload(request):
    f = request.FILES.get("video")
    if not f or f.content_type not in ALLOWED_VIDEOS or f.size > 40 * 1024 * 1024:
        return JsonResponse({"error": "bad"}, status=400)
    v = Video.objects.create(user=request.user, data=f.read(), content_type=f.content_type,
                             caption=request.POST.get("caption", "").strip()[:200])
    return JsonResponse({"ok": True, "id": v.id})


@login_required
def video_media(request, vid):
    v = get_object_or_404(Video, id=vid)
    return _ranged(request, bytes(v.data), v.content_type)


@login_required
@require_POST
def video_like(request, vid):
    v = get_object_or_404(Video.objects.defer("data"), id=vid)
    like, created = VideoLike.objects.get_or_create(video=v, user=request.user)
    if not created:
        like.delete()
    return JsonResponse({"liked": created, "count": v.likes.count()})


@login_required
def video_comments(request, vid):
    v = get_object_or_404(Video.objects.defer("data"), id=vid)
    if request.method == "POST":
        text = request.POST.get("text", "").strip()[:300]
        if text:
            VideoComment.objects.create(video=v, user=request.user, text=text)
    cs = v.comments.select_related("user").order_by("-created")[:80]
    return JsonResponse({"count": v.comments.count(), "items": [
        {"id": c.user_id, "user": c.user.username, "text": c.text, "ts": int(c.created.timestamp())} for c in cs]})


@login_required
@require_POST
def video_delete(request, vid):
    Video.objects.filter(id=vid, user=request.user).delete()
    return JsonResponse({"ok": True})


# ---------------- Jonli efir ----------------
@login_required
def live_list(request):
    me = request.user
    lives = (Live.objects.filter(ended__isnull=True, connected=True,
                                 started__gte=timezone.now() - timedelta(seconds=settings.LIVE_LIMIT_SECONDS))
             .filter(Q(host__profile__live_audience="all") | Q(host__profile__isnull=True)
                     | Q(host_id__in=contact_ids(me)) | Q(host=me))
             .select_related("host").order_by("-started"))
    return render(request, "live_list.html", {"lives": lives})


@login_required
@require_POST
def live_start(request):
    title = request.POST.get("title", "").strip()[:80] or f"{request.user.username}"
    Live.objects.filter(host=request.user, ended__isnull=True).update(ended=timezone.now(), connected=False)
    live = Live.objects.create(host=request.user, title=title)
    return redirect("live_room", live_id=live.id)


@login_required
def live_room(request, live_id):
    live = get_object_or_404(Live.objects.select_related("host"), id=live_id)
    expired = (timezone.now() - live.started).total_seconds() >= settings.LIVE_LIMIT_SECONDS
    if live.ended or expired or not can_watch(request.user, live):
        return redirect("live_list")
    return render(request, "live_room.html", {"live": live, "is_host": live.host_id == request.user.id})


@login_required
@require_POST
def live_token(request, live_id):
    live = get_object_or_404(Live, id=live_id, ended__isnull=True)
    if not (settings.LIVEKIT_URL and settings.LIVEKIT_API_KEY) or not can_watch(request.user, live):
        return JsonResponse({"error": "unavailable"}, status=404)
    host = live.host_id == request.user.id
    tok = livekit_token(f"u{request.user.id}-{uuid.uuid4().hex[:6]}", request.user.username,
                        f"live-{live.id}", host)
    return JsonResponse({"token": tok, "url": settings.LIVEKIT_URL})


# ---------------- PWA ----------------
def manifest(request):
    icons = [{"src": static(f"icons/icon-{n}.png"), "sizes": f"{n}x{n}", "type": "image/png",
              "purpose": "any maskable"} for n in (192, 512)]
    return JsonResponse({
        "name": "UzConnect", "short_name": "UzConnect", "start_url": "/", "scope": "/",
        "display": "standalone", "background_color": "#0b0816", "theme_color": "#0b0816",
        "description": "Chat, hikoyalar, videolar, jonli efir va qo'ng'iroqlar", "icons": icons,
    }, content_type="application/manifest+json")


def service_worker(request):
    js = ("self.addEventListener('install',()=>self.skipWaiting());"
          "self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));"
          "self.addEventListener('fetch',()=>{});")
    resp = HttpResponse(js, content_type="application/javascript")
    resp["Cache-Control"] = "no-cache"
    return resp
