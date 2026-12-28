from channels.layers import get_channel_layer
from django.contrib import messages
from django.utils.text import slugify
import secrets
import logging
from asgiref.sync import async_to_sync
import os
from .models import Message
from .services import broadcast
from . import click, payme, storage
from .models import Order, PushAd
from . import extra, privacy
from .models import Follow
from .premium import is_premium, live_limit, story_error
from . import push
from django.utils.http import content_disposition_header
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
from django.db.models import Count, F, Q
from django.http import HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.templatetags.static import static
from django.urls import reverse, reverse_lazy
from django.utils import timezone
from django.utils.http import url_has_allowed_host_and_scheme
from django.views.decorators.http import require_POST

from .i18n import LANGS, texts
from .models import (Attachment, Friend, Invoice, Live, Message, Profile, ReadState, Room, Story, StoryView,
                     Video, VideoComment, VideoLike)
from .services import GENERAL, broadcast, can_watch, contact_ids, get_profile, livekit_token

User = get_user_model()
ALLOWED_IMAGES = {"image/jpeg", "image/png", "image/gif", "image/webp"}
ALLOWED_VIDEOS = {"video/mp4", "video/webm", "video/quicktime", "video/3gpp", "video/x-matroska"}


def healthz(request):
    """Render tekshiruvi uchun: sayt tirik ekanini bildiradi (kirish talab qilinmaydi)."""
    return HttpResponse("ok", content_type="text/plain")


# ---------------- Chatlar ----------------
@login_required
def home(request, room_id=None):
    me, T = request.user, texts(request.lang)
    saved_room = me.rooms.filter(is_group=False, name="__saved__").first()
    if not saved_room:
        saved_room = Room.objects.create(name="__saved__")
        saved_room.members.add(me)
    rooms = me.rooms.all()
    current, msgs, title, peer = None, [], "", None
    if room_id:
        current = get_object_or_404(rooms, id=room_id)
        msgs = list(current.messages.exclude(hidden=me).select_related("sender").order_by("-created")[:100])[::-1]
        last = current.messages.order_by("-id").values_list("id", flat=True).first() or 0
        ReadState.objects.update_or_create(user=me, room=current, defaults={"last_read": last})
    read = dict(ReadState.objects.filter(user=me).values_list("room_id", "last_read"))
    items = []
    for r in rooms.exclude(hidden_for=me):
        if r.is_group:
            t = T["general"] if r.name == GENERAL else r.name
            av, pid = reverse("avatar_room", args=[r.id]), None
        else:
            o = r.members.exclude(id=me.id).first() or me
            t, av, pid = o.username, reverse("avatar", args=[o.id]), o.id
            if r.id == saved_room.id:
                t, pid = "薄 Saqlangan xabarlar", None
        items.append({"room": r, "title": t, "av": av, "peer_id": pid, "last": r.messages.select_related("sender").last(),
                      "unread": r.messages.filter(id__gt=read.get(r.id, 0)).exclude(sender=me).count()})
        if current and r.id == current.id:
            title = t
            if pid and pid != me.id:
                peer = {"id": pid, "name": t}
            cur_av = av
    items.sort(key=lambda i: i["last"].created if i["last"] else i["room"].created, reverse=True)
    return render(request, "chat.html", {"is_admin": bool(room_id) and request.user.rooms.filter(Q(owner=request.user) | Q(admins=request.user), id=room_id).exists(), "items": items, "current": current, "msgs": msgs, "title": title,
                                         "peer": peer, "cur_av": cur_av if current else "",
                                         "saved_id": saved_room.id,
                                         "manageable": bool(current and current.is_group and current.name != GENERAL)})


@login_required
def users(request):
    q = request.GET.get("q", "").strip().lstrip("@")
    qs = User.objects.filter(username__icontains=q).exclude(id=request.user.id)[:8] if q else []
    key = q.rstrip("/").split("/")[-1]
    rooms = Room.objects.filter(Q(is_public=True, name__icontains=key) | Q(handle__iexact=key.replace(" ", "-")),
                                is_group=True).defer("photo")[:8] if key else []
    return JsonResponse({"users": [{"id": u.id, "name": u.username} for u in qs],
                         "rooms": [{"name": r.name, "url": f"/{r.handle}/" if r.handle else f"/join/{r.slug}/{r.invite}/"}
                                   for r in rooms if r.handle or r.invite]})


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
    public = "public" in request.POST
    handle = slugify(name, allow_unicode=True)[:60] or None
    if public and handle and handle_taken(handle):
        messages.error(request, "Bu guruh nomi band. Boshqa nom yozing.")
        return redirect("home")
    room = Room.objects.create(name="則 " + name, is_group=True, owner=request.user, is_public=public,
                               invite=secrets.token_urlsafe(16) if public else "",
                               handle=handle if public else None)
    names = [n.strip().lstrip("@") for n in request.POST.get("members", "").split(",") if n.strip()]
    room.members.add(request.user, *User.objects.filter(username__in=names[:50]))
    room.admins.add(request.user)
    return redirect("room", room_id=room.id)


# ---------------- Guruhni boshqarish ----------------
def _managed_group(user, room_id):
    return get_object_or_404(user.rooms.exclude(name=GENERAL), id=room_id, is_group=True)


def _members_json(room, me):
    admins = set(room.admins.values_list("id", flat=True))
    items = [{"id": u.id, "name": u.username, "owner": u.id == room.owner_id,
              "admin": u.id == room.owner_id or u.id in admins}
             for u in room.members.order_by("username")[:300]]
    if room.hide_members and not room.is_admin(me):  # faqat ega, adminlar va o'zi
        items = [m for m in items if m["admin"] or m["id"] == me.id]
    items.sort(key=lambda m: (not m["owner"], not m["admin"], m["name"].lower()))
    return JsonResponse({"members": items, "manage": room.is_admin(me), "owner": room.owner_id == me.id,
                         "me": me.id, "count": room.members.count()})


@login_required
def group_members(request, room_id):
    room = _managed_group(request.user, room_id)
    return _members_json(room, request.user)


@login_required
@require_POST
def group_add(request, room_id):
    room = _managed_group(request.user, room_id)
    if not (room.has(request.user, "add") or room.members_add):
        return JsonResponse({"error": "forbidden"}, status=403)
    if room.is_full():
        return JsonResponse({"error": "full"}, status=403)
    name = request.POST.get("username", "").strip().lstrip("@")
    u = User.objects.filter(username__iexact=name).first()
    if not u:
        return JsonResponse({"error": "not_found"}, status=404)
    if room.banned.filter(id=u.id).exists() and not room.has(request.user, "ban"):
        return JsonResponse({"error": "forbidden"}, status=403)
    if u != request.user and not privacy.may_message(request.user, u):
        return JsonResponse({"error": "forbidden"}, status=403)
    room.banned.remove(u)
    room.members.add(u)
    return _members_json(room, request.user)


@login_required
@require_POST
def group_member(request, room_id, uid, act):
    """act: admin | unadmin | remove | leave. Egasini hech kim olib tashlay olmaydi."""
    room = _managed_group(request.user, room_id)
    me, target = request.user, get_object_or_404(room.members, id=uid)
    if act == "leave":
        if target != me or room.owner_id == me.id:
            return JsonResponse({"error": "forbidden"}, status=403)
        room.admins.remove(me)
        room.members.remove(me)
        return JsonResponse({"left": True, "url": reverse("home")})
    target_admin = room.admins.filter(id=target.id).exists()
    allowed = room.is_admin(me) and target.id != room.owner_id and target != me
    if not room.has(me, "ban" if act == "remove" else "admins"):
        allowed = False
    if act in ("unadmin", "remove") and target_admin and room.owner_id != me.id:
        allowed = False
    if not allowed or act not in ("admin", "unadmin", "remove"):
        return JsonResponse({"error": "forbidden"}, status=403)
    if act == "admin":
        room.admins.add(target)
    elif act == "unadmin":
        room.admins.remove(target)
    else:
        room.admins.remove(target)
        room.members.remove(target)
        room.banned.add(target)
    return _members_json(room, me)


# ---------------- Do'stlar va kontaktlar ----------------
def norm_phone(raw):
    """Telefonni faqat raqamlarga keltiradi. 9 xonali O'zbekiston raqamiga 998 qo'shiladi."""
    d = re.sub(r"\D", "", str(raw or ""))
    if d.startswith("00"):
        d = d[2:]
    if len(d) == 9:
        d = "998" + d
    return d if 9 <= len(d) <= 15 else ""


@login_required
@require_POST
def friend_toggle(request, username):
    other = get_object_or_404(User, username=username)
    if other == request.user:
        return JsonResponse({"error": "self"}, status=400)
    link, created = Friend.objects.get_or_create(user=request.user, friend=other)
    if not created:
        link.delete()
    return JsonResponse({"friend": created, "count": Friend.objects.filter(friend=other).count()})


@login_required
def friends_page(request):
    me = request.user
    mine = list(User.objects.filter(friend_of__user=me).order_by("username"))
    mine_ids = {u.id for u in mine}
    fans = list(User.objects.filter(friend_links__friend=me).exclude(id__in=mine_ids).order_by("username")[:100])
    return render(request, "friends.html", {"friends": mine, "fans": fans, "prof": request.profile})


@login_required
@require_POST
def contacts_match(request):
    try:
        raw = json.loads(request.body).get("phones", [])
    except (ValueError, AttributeError):
        return JsonResponse({"error": "bad"}, status=400)
    if not isinstance(raw, list):
        return JsonResponse({"error": "bad"}, status=400)
    phones = {p for p in (norm_phone(x) for x in raw[:1000]) if p}
    friends = set(Friend.objects.filter(user=request.user).values_list("friend_id", flat=True))
    found = (Profile.objects.filter(phone__in=phones).exclude(user=request.user)
             .select_related("user").defer("avatar")[:200])
    return JsonResponse({"checked": len(phones), "users": [
        {"id": p.user_id, "name": p.user.username, "friend": p.user_id in friends} for p in found]})


def register(request):
    form = UserCreationForm(request.POST or None)
    if request.method == "POST" and form.is_valid():
        user = form.save()
        lang = request.lang if request.lang in LANGS else "uz"
        Profile.objects.create(user=user, lang=lang)
        general, _ = Room.objects.get_or_create(name=GENERAL, is_group=True)
        general.members.add(user)
        login(request, user)
        nxt = request.GET.get("next", "")
        if nxt and url_has_allowed_host_and_scheme(nxt, allowed_hosts={request.get_host()}):
            return redirect(nxt)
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
    if not (room.media or not room.is_group or room.is_admin(request.user)):
        return JsonResponse({"error": "media_off"}, status=403)
    if not room.can_write(request.user):
        return JsonResponse({"error": "only_admins"}, status=403)
    if not f or f.size > 20 * 1024 * 1024:
        return JsonResponse({"error": "bad file"}, status=400)
    ctype = (f.content_type or "").split(";")[0]
    if ctype in ALLOWED_IMAGES:
        kind = "image"
    elif ctype in ("video/mp4", "video/webm", "video/quicktime"):
        kind = "video"
    elif ctype in ("audio/webm", "audio/mp4", "audio/ogg", "audio/mpeg", "audio/wav"):
        kind = "audio"
    else:
        kind, ctype = "file", "application/octet-stream"
    m = Message.objects.create(room=room, sender=request.user, has_image=True, kind=kind,
                               filename=f.name[-120:], text=request.POST.get("text", "").strip()[:500])
    Attachment.objects.create(message=m, data=f.read(), content_type=ctype)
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
    resp = _ranged(request, bytes(m.attachment.data), m.attachment.content_type)
    resp["Cache-Control"] = "private, max-age=86400"
    if m.kind == "file":
        resp["Content-Disposition"] = content_disposition_header(True, m.filename)
    return resp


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
    return render(request, "profile.html", {
        "u": u, "p": p, "vids": vids, "live": live, "mine": u.id == request.user.id,
        "is_friend": Friend.objects.filter(user=request.user, friend=u).exists(),
        "follow": Follow.objects.filter(follower=request.user, target=u).first(),
        "n_followers": u.followers.filter(approved=True).count(),
        "n_following": u.following.filter(approved=True).count(),
        "requests": u.followers.filter(approved=False).select_related("follower") if u == request.user else [],
        "n_friends": Friend.objects.filter(user=u).count(),
        "n_views": sum(v.views for v in vids)})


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
    return render(request, "settings.html", {"click": click.enabled(), "payme": payme.enabled(), "prof": request.profile, "pay": settings.PAY_DETAILS,
                  "premium": is_premium(request.user.id), "bots": request.user.bots.select_related("user"), "ad_price": PushAd.PRICE, "myvids": Video.objects.defer("data").filter(user=request.user).order_by("-created")})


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
    elif key == "ads":
        q.update(ads=bool(val))
    elif key == "allow_calls":
        q.update(allow_calls=bool(val))
    elif key == "bio":
        q.update(bio=str(val).strip()[:160])
    elif key == "phone":
        phone = norm_phone(val)
        if str(val).strip() and not phone:
            return JsonResponse({"error": "phone_bad"}, status=400)
        if phone and Profile.objects.filter(phone=phone).exclude(user=request.user).exists():
            return JsonResponse({"error": "phone_taken"}, status=400)
        q.update(phone=phone)
        return JsonResponse({"ok": True, "value": phone})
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
    items = list(Story.objects.filter(created__gte=_fresh(), room__isnull=True, user_id__in=contact_ids(me)).exclude(content_type="deleted").exclude(user_id__in=privacy.hidden_ids(me))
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
    for s in (Story.objects.filter(created__gte=_fresh(), room__members=me).exclude(content_type="deleted")
              .defer("data", "room__photo").select_related("room").order_by("created")):
        g = groups.setdefault(f"r{s.room_id}", {"id": s.user_id, "name": "則 " + s.room.name, "me": False, "items": []})
        g["items"].append({"id": s.id, "kind": s.kind, "caption": s.caption, "ts": int(s.created.timestamp()),
                           "seen": False, "views": None})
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
    elif f.content_type in ALLOWED_VIDEOS and f.size <= 60 * 1024 * 1024:
        kind = "video"
    else:
        return JsonResponse({"error": "bad file"}, status=400)
    err = story_error(request.user)
    if err:
        return JsonResponse({"error": err}, status=403)
    Story.objects.create(user=request.user, kind=kind, data=f.read(), content_type=f.content_type,
                         caption=request.POST.get("caption", "").strip()[:200])
    return JsonResponse({"ok": True})


def _visible_story(user, sid):
    s = get_object_or_404(Story.objects.defer("data").exclude(content_type="deleted"), id=sid, created__gte=_fresh())
    if s.room_id:
        return s if s.room.members.filter(id=user.id).exists() else None
    if s.user_id != user.id and s.user_id not in contact_ids(user):
        return None
    return s


@login_required
def story_media(request, sid):
    s = _visible_story(request.user, sid) and Story.objects.select_related("user").get(id=sid)
    if not s or (not s.room_id and not privacy.can_see(request.user, s.user)):
        return HttpResponse(status=404)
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
    Story.objects.filter(id=sid, user=request.user).update(data=b"", caption="", content_type="deleted")
    return JsonResponse({"ok": True})


# ---------------- Videolar (Reels) ----------------
@login_required
def videos(request):
    qs = Video.objects.filter(series="").defer("data").select_related("user").annotate(
        nl=Count("likes", distinct=True), nc=Count("comments", distinct=True))
    who = request.GET.get("u", "")
    if who:
        qs = qs.filter(user__username=who)
    qs = qs.exclude(user_id__in=privacy.hidden_ids(request.user))
    tab = request.GET.get("f", "")
    tag = request.GET.get("tag", "").strip().lstrip("#")[:50]
    if tag:
        qs = qs.filter(caption__iregex=rf"#{re.escape(tag)}(\W|$)")
    if tab == "follow":
        qs = qs.filter(user_id__in=Follow.objects.filter(follower=request.user, approved=True).values("target_id"))
    items = list(qs.order_by("-created")[:40])
    if not who and tab != "follow" and not tag:
        ads = list(qs.filter(order__kind="ad", order__approved__gte=timezone.now() - timedelta(days=1)))
        ads = list({a.id: a for a in ads}.values())
        items = ads + [x for x in items if x.id not in {a.id for a in ads}]
    liked = set(VideoLike.objects.filter(user=request.user, video_id__in=[v.id for v in items])
                .values_list("video_id", flat=True))
    saved = set(request.user.saved.values_list("video_id", flat=True))
    followed = set(Follow.objects.filter(follower=request.user).values_list("target_id", flat=True))
    nolikes = set(privacy.Privacy.objects.filter(hide_likes=True).exclude(user=request.user).values_list("user_id", flat=True))
    for v in items:
        v.liked = v.id in liked
        v.saved = v.id in saved
        v.followed = v.user_id in followed
        if v.user_id in nolikes:
            v.nl = ""
    return render(request, "videos.html", {"items": items, "who": who})


@login_required
@require_POST
def video_upload(request):
    f = request.FILES.get("video")
    if not f or f.content_type not in ALLOWED_VIDEOS or f.size > storage.max_size():
        return JsonResponse({"error": "bad"}, status=400)
    ep = request.POST.get("episode", "")
    key = storage.save(f) if storage.enabled() else ""
    v = Video.objects.create(user=request.user, file_key=key, data=b"" if key else f.read(), content_type=f.content_type,
                             series=request.POST.get("series", "").strip()[:80],
                             episode=min(int(ep), 9999) if ep.isdecimal() else 0,
                             caption=request.POST.get("caption", "").strip()[:200])
    push.notify(f"{request.user.username} yangi video joyladi", "/feed/", skip=request.user.id)
    return JsonResponse({"ok": True, "id": v.id})


@login_required
def video_media(request, vid):
    v = get_object_or_404(Video, id=vid)
    if not privacy.can_see(request.user, v.user):
        return HttpResponse(status=404)
    if v.file_key:
        return redirect(storage.url(v.file_key))
    return _ranged(request, bytes(v.data), v.content_type)


@login_required
@require_POST
def video_like(request, vid):
    v = get_object_or_404(Video.objects.defer("data"), id=vid)
    like, created = VideoLike.objects.get_or_create(video=v, user=request.user)
    if not created:
        like.delete()
    hide = v.user_id != request.user.id and privacy.of(v.user).hide_likes
    return JsonResponse({"liked": created, "count": "" if hide else v.likes.count()})


@login_required
@require_POST
def video_view(request, vid):
    """Har bir foydalanuvchi uchun bitta sessiyada bir marta hisoblanadi; egasining ko'rishi hisoblanmaydi."""
    v = get_object_or_404(Video.objects.defer("data"), id=vid)
    seen = request.session.get("vseen", [])
    if v.user_id != request.user.id and vid not in seen:
        Video.objects.filter(id=vid).update(views=F("views") + 1)
        request.session["vseen"] = (seen + [vid])[-500:]
    return JsonResponse({"views": Video.objects.filter(id=vid).values_list("views", flat=True).first()})


@login_required
def video_comments(request, vid):
    v = get_object_or_404(Video.objects.defer("data"), id=vid)
    if request.method == "POST":
        text = request.POST.get("text", "").strip()[:300]
        err = text and privacy.comment_error(request.user, v.user, text)
        if err:
            return JsonResponse({"error": err}, status=403)
        if text:
            VideoComment.objects.create(video=v, user=request.user, text=text)
    if not privacy.can_see(request.user, v.user):
        return JsonResponse({"error": "yopiq"}, status=404)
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
                                 started__gte=timezone.now() - timedelta(seconds=settings.LIVE_LIMIT_SECONDS * 3))
             .filter(Q(host__profile__live_audience="all") | Q(host__profile__isnull=True)
                     | Q(host_id__in=contact_ids(me)) | Q(host=me))
             .select_related("host").order_by("-started"))
    lives = [x for x in lives.select_related("room") if x.room_id is None and can_watch(me, x)] + [
        x for x in Live.objects.filter(ended__isnull=True, connected=True, room__isnull=False).select_related("host", "room") if can_watch(me, x)]
    return render(request, "live_list.html", {"lives": lives})


@login_required
@require_POST
def live_start(request):
    until = extra.live_ban_until(request.user)
    if until:
        return HttpResponse(f"Qoidabuzarlik uchun efir {timezone.localtime(until):%d.%m.%Y} gacha yopilgan.", status=403)
    title = request.POST.get("title", "").strip()[:80] or f"{request.user.username}"
    Live.objects.filter(host=request.user, ended__isnull=True).update(ended=timezone.now(), connected=False)
    live = Live.objects.create(host=request.user, title=title)
    ids = None if request.profile.live_audience == "all" else contact_ids(request.user)
    push.notify(f"{request.user.username} jonli efir boshladi", f"/live/{live.id}/", ids, skip=request.user.id)
    return redirect("live_room", live_id=live.id)


@login_required
def live_room(request, live_id):
    live = get_object_or_404(Live.objects.select_related("host"), id=live_id)
    expired = (timezone.now() - live.started).total_seconds() >= live_limit(live.host_id)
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
        "display": "standalone", "background_color": "#021b45", "theme_color": "#021b45",
        "description": "Chat, hikoyalar, videolar, jonli efir va qo'ng'iroqlar", "icons": icons,
    }, content_type="application/manifest+json")


def service_worker(request):
    js = ("self.addEventListener('install',()=>self.skipWaiting());"
          "self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));"
          "self.addEventListener('fetch',()=>{});"
          "self.addEventListener('push',e=>{const d=e.data.json();e.waitUntil(self.registration.showNotification(d.title,{body:d.body,icon:'/static/icons/icon-192.png',data:d.url}))});"
          "self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(self.clients.openWindow(e.notification.data))});")
    resp = HttpResponse(js, content_type="application/javascript")
    resp["Cache-Control"] = "no-cache"
    return resp


@login_required
def feed(request):
    return redirect("videos")


@login_required
def studio(request):
    return render(request, "studio.html")


@login_required
@require_POST
def room_remove(request, room_id):
    """Shaxsiy chat: faqat o'zimdan. Guruh: chiqish; egasi bo'lsa butunlay o'chadi."""
    room = get_object_or_404(request.user.rooms, id=room_id)
    if not room.is_group:
        for m in room.messages.all():
            m.hidden.add(request.user)
        room.hidden_for.add(request.user)
    elif room.owner_id == request.user.id:
        room.delete()
    else:
        room.members.remove(request.user)
        room.admins.remove(request.user)
    return JsonResponse({"ok": True})


@login_required
@require_POST
def message_delete(request, mid):
    m = get_object_or_404(Message.objects.select_related("room"), id=mid, room__members=request.user)
    if request.POST.get("all") != "1":  # faqat o'zimdan o'chirish
        m.hidden.add(request.user)
        return JsonResponse({"ok": True})
    if m.sender_id != request.user.id and not (m.room.is_group and m.room.has(request.user, "delete")):
        return JsonResponse({"error": "forbidden"}, status=403)
    rid = m.room_id
    m.delete()
    try:
        async_to_sync(get_channel_layer().group_send)(f"room_{rid}", {"type": "chat.message", "deleted": mid, "user": request.user.username})
    except Exception:
        logging.getLogger(__name__).exception("delete broadcast failed")
    return JsonResponse({"ok": True})


@login_required
@require_POST
def order_create(request):
    kind, f = request.POST.get("kind"), request.FILES.get("receipt")
    video = None
    if kind == "ad":
        video = Video.objects.defer("data").filter(user=request.user, id=request.POST.get("video") or 0).first()
    if kind not in ("month", "year", "ad") or (kind == "ad" and not video) or not f \
            or f.content_type not in ALLOWED_IMAGES or f.size > 5 * 1024 * 1024:
        messages.error(request, "To'lov turi, video (reklama uchun) va chek rasmini tanlang")
    else:
        Order.objects.create(user=request.user, kind=kind, video=video, receipt=f.read(), receipt_type=f.content_type)
        messages.success(request, "Chek qabul qilindi. Tekshirilgach yoqiladi.")
    return redirect("settings")


@login_required
def series(request):
    qs = Video.objects.exclude(series="").defer("data").select_related("user").order_by("series", "user_id", "episode", "id")
    return render(request, "series.html", {"items": qs.order_by("-created")[:100], "r2": storage.enabled()})


@login_required
@require_POST
def group_settings(request, room_id):
    room = _managed_group(request.user, room_id)
    me, P, act = request.user, request.POST, request.POST.get("act")
    need = {"name": "info", "lock": "info", "perms": "ban", "link": "add", "pin": "pin", "unban": "ban",
            "rights": "admins", "transfer": "owner", "delete": "owner", "handle": "add",
            "promote": "admins", "demote": "admins", "kick": "ban"}.get(act)
    if not need or not (room.has(me, need)):
        return HttpResponse(status=403)
    uid = P.get("user", "")
    uid = int(uid) if uid.isdecimal() else 0
    if act == "name" and P.get("name", "").strip():
        room.name = "則 " + P["name"].strip()[:70]
    elif act == "lock":
        room.only_admins = not room.only_admins
    elif act == "perms":
        room.media, room.members_add, room.links = "media" in P, "members_add" in P, "links" in P
        room.about = P.get("about", "").strip()[:255]
        room.slow = int(P["slow"]) if P.get("slow") in ("0", "10", "30", "60", "300", "3600") else 0
        if room.has(me, "info"):
            public = "is_public" in P
            if public or room.members.count() <= room.LIMITS[False]:
                room.is_public = public
        if room.is_public and not room.invite:
            room.invite = secrets.token_urlsafe(16)
    elif act == "handle":
        h = slugify(P.get("handle", ""), allow_unicode=True)[:60]
        if not h or handle_taken(h, room.id):
            messages.error(request, "Bu nom band yoki bo窶h. Boshqa nom yozing.")
        else:
            room.handle = h
    elif act == "link":
        room.invite = secrets.token_urlsafe(16)
    elif act == "pin":
        room.pinned = P.get("text", "").strip()[:500]
    elif act == "unban":
        room.banned.remove(uid)
    elif act == "rights" and uid != me.id and room.admins.filter(id=uid).exists():
        mine = [k for k, _ in room.RIGHTS if room.has(me, k)]
        room.rights[str(uid)] = [k for k in P.getlist("right") if k in mine]
    elif act in ("promote", "demote", "kick") and uid not in (me.id, room.owner_id) and room.members.filter(id=uid).exists():
        if act == "promote":
            room.admins.add(uid)
        elif act == "demote":
            room.admins.remove(uid)
            room.rights.pop(str(uid), None)
        elif room.owner_id == me.id or not room.admins.filter(id=uid).exists():
            room.members.remove(uid)
            room.admins.remove(uid)
            room.banned.add(uid)
    elif act == "transfer" and room.members.filter(id=uid).exists():
        room.owner_id = uid
        room.admins.add(uid, me)
    elif act == "delete":
        room.delete()
        return redirect("home")
    room.save()
    return redirect("group_manage", room_id=room.id)


@login_required
def group_manage(request, room_id):
    room = _managed_group(request.user, room_id)
    me = request.user
    if not room.is_admin(me):
        return HttpResponse(status=403)
    if not room.invite:
        room.invite = secrets.token_urlsafe(16)
        room.save(update_fields=["invite"])
    admins = [(u, [(k, t, room.has(u, k)) for k, t in room.RIGHTS])
              for u in room.admins.exclude(id__in=[me.id, room.owner_id or 0])[:50]]
    return render(request, "manage.html", {
        "log": room.log.select_related("user")[:50],
        "room": room, "admins": admins, "banned": room.banned.all()[:100], "count": room.members.count(),
        "owner": room.owner_id == me.id, "members": room.members.exclude(id=me.id).order_by("username")[:200],
        "can": {k: room.has(me, k) for k, _ in room.RIGHTS}, "slows": [0, 10, 30, 60, 300, 3600]})


@login_required
def join(request, token, name=""):
    room = get_object_or_404(Room, invite=token, is_group=True)
    if room.banned.filter(id=request.user.id).exists():
        return HttpResponse("Siz bu guruhdan chiqarilgansiz", status=403)
    if room.is_full() and not room.members.filter(id=request.user.id).exists():
        return HttpResponse("Guruh to窶詫gan", status=403)
    if request.method == "POST":
        room.members.add(request.user)
        return redirect("room", room_id=room.id)
    return render(request, "join.html", {"room": room})


@login_required
def group_call(request, room_id):
    room = get_object_or_404(request.user.rooms, id=room_id, is_group=True)
    return render(request, "gcall.html", {"room": room, "sfu": bool(settings.LIVEKIT_URL and settings.LIVEKIT_API_KEY)})


@login_required
def group_token(request, room_id):
    room = get_object_or_404(request.user.rooms, id=room_id, is_group=True)
    if not (settings.LIVEKIT_URL and settings.LIVEKIT_API_KEY):
        return JsonResponse({"error": "unavailable"}, status=404)
    tok = livekit_token(f"u{request.user.id}-{uuid.uuid4().hex[:6]}", request.user.username, f"group-{room.id}", True)
    return JsonResponse({"token": tok, "url": settings.LIVEKIT_URL})


@login_required
@require_POST
def video_presign(request):
    ct = request.POST.get("type", "")
    if not storage.enabled() or ct not in ("video/mp4", "video/webm", "video/quicktime"):
        return JsonResponse({"error": "unavailable"}, status=400)
    key = "videos/" + uuid.uuid4().hex
    request.session["upload"] = [key, ct]
    return JsonResponse({"url": storage.put_url(key, ct)})


@login_required
@require_POST
def video_commit(request):
    key, ct = request.session.pop("upload", [None, None])
    title = request.POST.get("title", "").strip()[:80]
    if not key or not title or not storage.enabled():
        return JsonResponse({"error": "bad"}, status=400)
    if storage.size(key) > storage.MAX_LONG:
        storage.delete(key)
        return JsonResponse({"error": "big"}, status=400)
    Video.objects.create(user=request.user, data=b"", file_key=key, content_type=ct, series=title)
    return JsonResponse({"ok": True})


@login_required
@require_POST
def send_text(request, room_id):
    room = get_object_or_404(request.user.rooms, id=room_id)
    text = request.POST.get("text", "").strip()[:4000]
    if not text:
        return JsonResponse({"error": "Xabar bo窶h"}, status=400)
    if not room.links and ("://" in text or "www." in text) and not room.is_admin(request.user):
        return JsonResponse({"error": "Bu guruhda havola yuborish taqiqlangan"}, status=403)
    if not room.can_write(request.user):
        return JsonResponse({"error": "Hozir yozolmaysiz: faqat adminlar yozadi yoki sekin rejim yoqilgan"}, status=403)
    m = Message.objects.create(room=room, sender=request.user, text=text)
    try:
        async_to_sync(broadcast)(m, request.user.username)
    except Exception:
        logging.getLogger(__name__).exception("broadcast failed")
    return JsonResponse(_msg_json(m, request.user.username))


def _msg_json(m, username):
    return {"id": m.id, "user": username, "text": m.text, "kind": m.kind, "name": m.filename,
            "image": f"/img/{m.id}/" if m.has_image else "", "time": timezone.localtime(m.created).strftime("%H:%M")}


@login_required
def new_messages(request, room_id):
    room = get_object_or_404(request.user.rooms, id=room_id)
    after = request.GET.get("after", "")
    qs = room.messages.exclude(hidden=request.user).select_related("sender").filter(id__gt=int(after) if after.isdecimal() else 0).order_by("-id")[:50]
    return JsonResponse({"messages": [_msg_json(m, m.sender.username) for m in reversed(list(qs))]})


@login_required
def public_groups(request):
    q = request.GET.get("q", "").strip()
    rooms = Room.objects.filter(is_group=True, is_public=True, name__icontains=q).exclude(invite="")[:50]
    return render(request, "public.html", {"rooms": rooms, "q": q})


@login_required
def room_state(request, room_id):
    room = get_object_or_404(request.user.rooms, id=room_id)
    ids = [int(i) for i in request.GET.get("ids", "").split(",") if i.isdecimal()][:200]
    qs = room.messages.filter(id__in=ids).exclude(hidden=request.user).values_list("id", "text")
    return JsonResponse({"messages": {str(i): t for i, t in qs}, "rooms": []})


@login_required
def my_rooms(request):
    out = [{"id": r.id, "name": r.name if r.is_group else ", ".join(
        u.username for u in r.members.exclude(id=request.user.id)[:2]) or "Saqlangan"}
        for r in request.user.rooms.all()[:100]]
    return JsonResponse({"rooms": out})


@login_required
@require_POST
def message_act(request, mid):
    # "unpin" uchun xonadagi istalgan xabar id si kifoya
    m = get_object_or_404(Message.objects.select_related("room"), id=mid, room__members=request.user)
    room, me, act = m.room, request.user, request.POST.get("act")
    if act == "edit":
        text = request.POST.get("text", "").strip()[:2000]
        link = not room.links and ("://" in text or "www." in text) and not room.is_admin(me)
        if m.sender_id != me.id or not text or link or (room.only_admins and not room.is_admin(me)):
            return JsonResponse({"error": "forbidden"}, status=403)
        m.text, m.edited = text, True
        m.save(update_fields=["text", "edited"])
    elif act == "pin":
        if room.is_group and not room.has(me, "pin"):
            return JsonResponse({"error": "forbidden"}, status=403)
        room.pinned = (m.text or m.filename or "Media")[:500]
        room.save(update_fields=["pinned"])
    elif act == "unpin":
        if room.is_group and not room.has(me, "pin"):
            return JsonResponse({"error": "forbidden"}, status=403)
        room.pinned = ""
        room.save(update_fields=["pinned"])
    elif act == "forward":
        to = get_object_or_404(me.rooms, id=request.POST.get("room") or 0)
        if not to.can_write(me) or (to.is_group and not to.media and m.has_image and not to.is_admin(me)) \
                or (not to.links and "://" in m.text and not to.is_admin(me)):
            return JsonResponse({"error": "forbidden"}, status=403)
        new = Message.objects.create(room=to, sender=me, text=m.text, has_image=m.has_image,
                                     kind=m.kind, filename=m.filename)
        if m.has_image:
            a = m.attachment
            Attachment.objects.create(message=new, data=a.data, content_type=a.content_type)
    return JsonResponse({"ok": True})


def handle_taken(handle, room_id=None):
    return handle in {"admin", "settings", "videos", "live", "friends", "login", "logout", "register", "feed", "studio", "healthz", "join", "public", "check"} or Room.objects.filter(handle=handle).exclude(id=room_id).exists()


def join_handle(request, handle):
    room = get_object_or_404(Room, handle__iexact=handle, is_group=True)
    if not request.user.is_authenticated:
        return render(request, "invite.html", {"room": room})
    if not room.invite:
        room.invite = secrets.token_urlsafe(16)
        room.save(update_fields=["invite"])
    return join(request, room.invite)


@login_required
def check(request):
    return render(request, "check.html", {"asgi": hasattr(request, "scope"), "turn": bool(os.environ.get("TURN_URL")), "redis": settings.REDIS_STATE})


# ---------------- Invoice / To'lov ----------------
@login_required
@require_POST
def invoice_create(request):
    currency = request.POST.get("currency", "USD").upper()
    if currency not in ("USD", "UZS"):
        currency = "USD"

    amount = (
        getattr(settings, "PREMIUM_PRICE_USD", "10.00")
        if currency == "USD"
        else getattr(settings, "PREMIUM_PRICE_UZS", "129000")
    )
    number = f"INV-{timezone.now().strftime('%Y%m%d%H%M%S')}-{request.user.id}"

    invoice = Invoice.objects.create(
        user=request.user,
        number=number,
        amount=amount,
        currency=currency,
        status="pending",
    )
    return redirect("invoice_detail", number=invoice.number)


@login_required
def invoice_detail(request, number):
    invoice = get_object_or_404(Invoice, number=number, user=request.user)
    return render(
        request,
        "payments/invoice_detail.html",
        {
            "invoice": invoice,
            "bank_account": getattr(settings, "BANK_ACCOUNT_NUMBER", ""),
            "bank_name": getattr(settings, "BANK_NAME", ""),
        },
    )
