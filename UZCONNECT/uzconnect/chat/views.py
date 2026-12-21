from django.conf import settings
import json
import time
import uuid
from django.contrib.auth import authenticate, login, logout
from django.contrib.auth.decorators import login_required
from django.contrib.auth.models import User
from django.db.models import Q
from django.http import JsonResponse, HttpResponse, Http404
from django.shortcuts import render, redirect, get_object_or_404
from django.utils import timezone
from django.views.decorators.http import require_POST
from .models import Profile, Room, Message, Story, VideoPost, LiveRoom, VideoLike, VideoComment, VideoView


def norm_phone(raw):
    digits = "".join(ch for ch in str(raw or "") if ch.isdigit())
    if digits.startswith("998") and len(digits) == 12:
        return "+" + digits
    if len(digits) == 9:
        return "+998" + digits
    return ("+" + digits) if digits else ""

def get_or_create_profile(user):
    prof, _ = Profile.objects.get_or_create(user=user)
    return prof

def healthz(request):
    return JsonResponse({"ok": True, "service": "uzconnect-v6"})

def login_view(request):
    if request.user.is_authenticated:
        return redirect("home")
    error = ""
    if request.method == "POST":
        username = request.POST.get("username", "").strip().lstrip("@")
        password = request.POST.get("password", "")
        user = authenticate(request, username=username, password=password)
        if user:
            login(request, user)
            p = get_or_create_profile(user)
            p.last_seen = time.time()
            p.save(update_fields=["last_seen"])
            return redirect(request.GET.get("next") or "home")
        error = "Login yoki parol noto‘g‘ri."
    return render(request, "login.html", {"error": error})

def register_view(request):
    if request.user.is_authenticated:
        return redirect("home")
    error = ""
    if request.method == "POST":
        username = request.POST.get("username", "").strip().lstrip("@").lower()
        password = request.POST.get("password", "")
        if len(username) < 3 or len(password) < 4:
            error = "Login kamida 3 belgi, parol kamida 4 belgi bo‘lsin."
        elif User.objects.filter(username=username).exists():
            error = "Bu login band."
        else:
            user = User.objects.create_user(username=username, password=password)
            phone = norm_phone(request.POST.get("phone", ""))
            prof = get_or_create_profile(user)
            prof.phone = phone
            prof.last_seen = time.time()
            prof.save(update_fields=["phone", "last_seen"])
            # Umumiy Telegram uslubidagi kanal va guruh
            general, _ = Room.objects.get_or_create(
                slug="uzconnect-umumiy",
                defaults={"title": "UzConnect Umumiy", "kind": "group", "owner": user},
            )
            general.members.add(user)
            news, _ = Room.objects.get_or_create(
                slug="uzconnect-rasmiy",
                defaults={"title": "UzConnect Rasmiy Kanal", "kind": "channel", "owner": user},
            )
            news.members.add(user)
            news.admins.add(user)
            login(request, user)
            return redirect("home")
    return render(request, "register.html", {"error": error})

def logout_view(request):
    logout(request)
    return redirect("login")

@login_required
def home(request):
    prof = get_or_create_profile(request.user)
    prof.last_seen = time.time()
    prof.save(update_fields=["phone", "last_seen"])
    rooms = request.user.chat_rooms.all().order_by("-created_at")
    if not rooms.exists():
        g, _ = Room.objects.get_or_create(
            slug="uzconnect-umumiy",
            defaults={"title": "UzConnect Umumiy", "kind": "group", "owner": request.user},
        )
        g.members.add(request.user)
        rooms = request.user.chat_rooms.all()
    return render(request, "chat.html", {
        "rooms": rooms,
        "room": None,
        "messages_list": [],
        "profile": prof,
        "peer": None,
        "is_admin": False,
    })

@login_required
def room_view(request, slug):
    prof = get_or_create_profile(request.user)
    prof.last_seen = time.time()
    prof.save(update_fields=["phone", "last_seen"])
    room = get_object_or_404(Room, slug=slug)
    room.members.add(request.user)
    rooms = request.user.chat_rooms.all().order_by("-created_at")
    msgs = room.messages.select_related("sender", "sender__profile").order_by("created_at")[:150]
    peer = None
    if room.kind == "dm":
        peer = room.members.exclude(id=request.user.id).first()
    is_admin = room.owner_id == request.user.id or room.admins.filter(id=request.user.id).exists()
    members = room.members.all()
    return render(request, "chat.html", {
        "rooms": rooms,
        "room": room,
        "messages_list": msgs,
        "profile": prof,
        "peer": peer,
        "is_admin": is_admin,
        "members": members,
    })

@login_required
@require_POST
def create_room(request):
    title = request.POST.get("title", "").strip()
    kind = request.POST.get("kind", "group")
    if kind not in ("group", "channel"):
        kind = "group"
    if not title:
        return redirect("home")
    slug = f"{kind}-{uuid.uuid4().hex[:8]}"
    room = Room.objects.create(slug=slug, title=title, kind=kind, owner=request.user)
    room.members.add(request.user)
    room.admins.add(request.user)
    return redirect("room", slug=room.slug)

@login_required
@require_POST
def room_manage_admin(request, slug):
    room = get_object_or_404(Room, slug=slug)
    if not (room.owner_id == request.user.id or room.admins.filter(id=request.user.id).exists()):
        return JsonResponse({"ok": False, "error": "Ruxsat yo‘q"}, status=403)
    target_user = request.POST.get("username", "").strip().lstrip("@")
    action = request.POST.get("action", "promote")
    u = User.objects.filter(username=target_user).first()
    if not u:
        return JsonResponse({"ok": False, "error": "Foydalanuvchi topilmadi"}, status=404)
    room.members.add(u)
    if action == "promote":
        room.admins.add(u)
    elif action == "demote" and u.id != room.owner_id:
        room.admins.remove(u)
    elif action == "kick" and u.id != room.owner_id:
        room.admins.remove(u)
        room.members.remove(u)
    return JsonResponse({"ok": True})

@login_required
@require_POST
def dm_open(request, username):
    target = get_object_or_404(User, username=username.lstrip("@"))
    if target.id == request.user.id:
        return JsonResponse({"url": "/"})
    a, b = sorted([request.user.id, target.id])
    slug = f"dm-{a}-{b}"
    room, _ = Room.objects.get_or_create(slug=slug, defaults={"title": target.username, "kind": "dm"})
    room.members.add(request.user, target)
    return JsonResponse({"url": f"/r/{room.slug}/"})

@login_required
@require_POST
def room_upload(request, slug):
    room = get_object_or_404(Room, slug=slug)
    if room.kind == "channel" and not (room.owner_id == request.user.id or room.admins.filter(id=request.user.id).exists()):
        return JsonResponse({"ok": False, "error": "Faqat adminlar yoza oladi"}, status=403)
    kind = request.POST.get("kind", "image")
    text = request.POST.get("text", "").strip()
    media = request.FILES.get("media") or request.FILES.get("image")
    lat = request.POST.get("lat")
    lng = request.POST.get("lng")

    msg = Message(room=room, sender=request.user, kind=kind, text=text)
    if media:
        msg.media = media
    if lat and lng:
        try:
            msg.lat = float(lat)
            msg.lng = float(lng)
            msg.kind = "location"
        except ValueError:
            pass
    msg.save()
    fname = msg.media.name.split("/")[-1] if msg.media else ""
    fsize = msg.media.size if msg.media else 0
    return JsonResponse({
        "ok": True,
        "id": msg.id,
        "user": request.user.username,
        "uc_id": f"UZ-{100000 + request.user.id}",
        "kind": msg.kind,
        "text": msg.text,
        "media": msg.media.url if msg.media else "",
        "filename": fname,
        "filesize": fsize,
        "lat": msg.lat,
        "lng": msg.lng,
        "time": timezone.localtime(msg.created_at).strftime("%H:%M"),
    })

@login_required
def users_search(request):
    q = request.GET.get("q", "").strip().lstrip("@").lower()
    qs = User.objects.select_related("profile").exclude(id=request.user.id)
    if q:
        qs = qs.filter(Q(username__icontains=q) | Q(profile__uc_id__icontains=q) | Q(profile__phone__icontains=q) | Q(id__icontains=q if q.isdigit() else "___"))
    users = []
    for u in qs[:20]:
        p = get_or_create_profile(u)
        users.append({"id": str(u.id), "name": u.username, "uc_id": p.uc_id})
    return JsonResponse({"users": users})

@login_required
def presence(request):
    ids = [x.strip() for x in request.GET.get("ids", "").split(",") if x.strip().isdigit()]
    now = time.time()
    out = {}
    for u in User.objects.select_related("profile").filter(id__in=ids):
        p = get_or_create_profile(u)
        online = (now - (p.last_seen or 0)) < 120
        out[str(u.id)] = {"online": online, "seen": p.last_seen or now}
    return JsonResponse({"p": out})

def avatar_view(request, user_id):
    u = User.objects.filter(id=user_id).first() if str(user_id).isdigit() else User.objects.filter(username=user_id).first()
    if u:
        p = get_or_create_profile(u)
        if p.avatar and p.avatar.storage.exists(p.avatar.name):
            return redirect(p.avatar.url)
    initial = (u.username[0].upper() if u and u.username else "U")
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0066ff"/><stop offset="55%" stop-color="#00a86b"/><stop offset="100%" stop-color="#e63946"/></linearGradient></defs><rect width="128" height="128" rx="36" fill="url(#g)"/><text x="50%" y="56%" dominant-baseline="middle" text-anchor="middle" fill="#fff" font-family="sans-serif" font-size="56" font-weight="700">{initial}</text></svg>'
    return HttpResponse(svg, content_type="image/svg+xml")

@login_required
def profile_view(request, username):
    u = get_object_or_404(User, username=username.lstrip("@"))
    p = get_or_create_profile(u)
    my_p = get_or_create_profile(request.user)
    is_friend = my_p.friends.filter(id=u.id).exists()
    videos = VideoPost.objects.filter(user=u).filter(
        Q(visibility="public") | Q(user=request.user) | (Q(visibility="friends") & Q(user__in=my_p.friends.all()))
    ).order_by("-created_at")
    return render(request, "profile.html", {"target": u, "target_profile": p, "is_friend": is_friend, "videos": videos})

@login_required
@require_POST
def friend_toggle(request, username):
    u = get_object_or_404(User, username=username.lstrip("@"))
    my_p = get_or_create_profile(request.user)
    if my_p.friends.filter(id=u.id).exists():
        my_p.friends.remove(u)
        added = False
    else:
        my_p.friends.add(u)
        added = True
    return JsonResponse({"ok": True, "friend": added})

@login_required
def stories_list(request):
    cutoff = time.time() - 86400
    my_p = get_or_create_profile(request.user)
    qs = Story.objects.filter(created_at__gte=cutoff).select_related("user", "user__profile").prefetch_related("viewers").order_by("-created_at")
    grouped = {}
    for s in qs:
        if s.user_id != request.user.id and s.visibility == "friends" and not my_p.friends.filter(id=s.user_id).exists():
            continue
        uid = str(s.user_id)
        if uid not in grouped:
            grouped[uid] = {"id": uid, "name": s.user.username, "me": s.user_id == request.user.id, "unseen": False, "items": []}
        seen = s.viewers.filter(id=request.user.id).exists()
        if not seen and s.user_id != request.user.id:
            grouped[uid]["unseen"] = True
        viewer_names = [v.username for v in s.viewers.all()[:30]] if s.user_id == request.user.id else []
        grouped[uid]["items"].append({
            "id": s.uid,
            "kind": s.kind,
            "caption": s.caption,
            "effect": s.effect,
            "ts": s.created_at,
            "seen": seen,
            "views": s.viewers.count(),
            "viewers": viewer_names,
        })
    groups = list(grouped.values())
    groups.sort(key=lambda g: (0 if g["me"] else 1, 0 if g["unseen"] else 1))
    return JsonResponse({"groups": groups})

@login_required
@require_POST
def story_upload(request):
    media = request.FILES.get("media")
    if not media:
        return JsonResponse({"ok": False}, status=400)
    kind = "video" if (media.content_type or "").startswith("video/") else "image"
    caption = request.POST.get("caption", "").strip()[:200]
    effect = request.POST.get("effect", "clear")[:32]
    visibility = request.POST.get("visibility", "friends")
    if visibility not in ("public", "friends"):
        visibility = "friends"
    s = Story.objects.create(user=request.user, kind=kind, media=media, caption=caption, effect=effect, visibility=visibility, created_at=time.time())
    return JsonResponse({"ok": True, "id": s.uid})

def story_media(request, uid):
    s = get_object_or_404(Story, uid=uid)
    if not s.media:
        raise Http404()
    return redirect(s.media.url)

@login_required
@require_POST
def story_seen(request, uid):
    s = get_object_or_404(Story, uid=uid)
    s.viewers.add(request.user)
    return JsonResponse({"ok": True, "views": s.viewers.count()})

@login_required
@require_POST
def story_delete(request, uid):
    s = get_object_or_404(Story, uid=uid, user=request.user)
    s.delete()
    return JsonResponse({"ok": True})

@login_required
def videos_page(request):
    my_p = get_or_create_profile(request.user)
    qs = VideoPost.objects.select_related("user", "user__profile").prefetch_related("likes", "comments", "views").filter(
        Q(visibility="public") | Q(user=request.user) | (Q(visibility="friends") & Q(user__in=my_p.friends.all()))
    ).order_by("-created_at")
    items = []
    for v in qs:
        items.append({
            "obj": v,
            "likes_count": v.likes.count(),
            "liked": v.likes.filter(user=request.user).exists(),
            "comments_count": v.comments.count(),
            "views_count": v.views.count(),
            "comments": list(v.comments.select_related("user").order_by("-created_at")[:10]),
        })
    return render(request, "videos.html", {"video_items": items, "profile": my_p})

@login_required
@require_POST
def video_like(request, uid):
    v = get_object_or_404(VideoPost, uid=uid)
    obj = VideoLike.objects.filter(video=v, user=request.user).first()
    if obj:
        obj.delete()
        liked = False
    else:
        VideoLike.objects.create(video=v, user=request.user)
        liked = True
    return JsonResponse({"ok": True, "liked": liked, "likes_count": v.likes.count()})

@login_required
@require_POST
def video_comment(request, uid):
    v = get_object_or_404(VideoPost, uid=uid)
    text = request.POST.get("text", "").strip()[:300]
    if not text:
        return JsonResponse({"ok": False}, status=400)
    c = VideoComment.objects.create(video=v, user=request.user, text=text)
    return JsonResponse({"ok": True, "user": request.user.username, "text": c.text, "count": v.comments.count()})

@login_required
@require_POST
def video_view(request, uid):
    v = get_object_or_404(VideoPost, uid=uid)
    VideoView.objects.get_or_create(video=v, user=request.user)
    return JsonResponse({"ok": True, "views_count": v.views.count()})

@login_required
@require_POST
def video_upload(request):
    video = request.FILES.get("video")
    if not video:
        return redirect("videos_page")
    title = request.POST.get("title", "20s Video").strip()[:140]
    effect = request.POST.get("effect", "clear")[:32]
    visibility = request.POST.get("visibility", "public")
    if visibility not in ("public", "friends"):
        visibility = "public"
    VideoPost.objects.create(user=request.user, title=title, video=video, effect=effect, visibility=visibility)
    return redirect("videos_page")

@login_required
def live_list(request):
    lives = LiveRoom.objects.filter(is_active=True).select_related("host").order_by("-created_at")
    return render(request, "live_list.html", {"lives": lives})

@login_required
@require_POST
def live_start(request):
    title = request.POST.get("title", "UzConnect Jonli Efir").strip()[:120]
    room = LiveRoom.objects.create(host=request.user, title=title, is_active=True, created_at=time.time())
    return redirect(f"/live/{room.uid}/?host=1")

@login_required
def live_room(request, live_id):
    room = LiveRoom.objects.filter(uid=live_id).first()
    is_host = 1 if (request.GET.get("host") == "1" or (room and room.host_id == request.user.id)) else 0
    return render(request, "live_room.html", {"live_id": live_id, "room": room, "is_host": is_host})

@login_required
def call_room(request, slug):
    room = get_object_or_404(Room, slug=slug)
    mode = request.GET.get("mode", "video").lower()
    if mode not in ("video", "audio"):
        mode = "video"
    return render(request, "call.html", {
        "room": room,
        "mode": mode,
        "turn_urls": getattr(settings, "TURN_URLS", ""),
        "turn_username": getattr(settings, "TURN_USERNAME", ""),
        "turn_credential": getattr(settings, "TURN_CREDENTIAL", ""),
    })

@login_required
def settings_page(request):
    prof = get_or_create_profile(request.user)
    return render(request, "settings.html", {"profile": prof})

@login_required
@require_POST
def settings_save(request):
    prof = get_or_create_profile(request.user)
    try:
        data = json.loads(request.body.decode("utf-8"))
    except Exception:
        data = request.POST
    key = data.get("key")
    val = data.get("value")
    if key == "bio":
        prof.bio = str(val or "")[:240]
    elif key == "theme" and val in ("auto", "light", "dark"):
        prof.theme = val
    elif key == "lang" and val in ("uz", "ru", "en"):
        prof.lang = val
    elif key == "online_privacy":
        prof.online_privacy = str(val)
    elif key == "live_privacy":
        prof.live_privacy = str(val)
    elif key == "allow_calls":
        prof.allow_calls = bool(val)
    prof.save()
    return JsonResponse({"ok": True})

@login_required
@require_POST
def settings_avatar(request):
    prof = get_or_create_profile(request.user)
    f = request.FILES.get("avatar")
    if not f:
        return JsonResponse({"ok": False}, status=400)
    prof.avatar = f
    prof.save()
    return JsonResponse({"ok": True, "url": prof.avatar.url})

@login_required
@require_POST
def settings_avatar_delete(request):
    prof = get_or_create_profile(request.user)
    if prof.avatar:
        prof.avatar.delete(save=False)
        prof.avatar = None
        prof.save()
    return JsonResponse({"ok": True})

@login_required
@require_POST
def contacts_sync(request):
    try:
        data = json.loads(request.body.decode("utf-8"))
    except Exception:
        return JsonResponse({"ok": False, "error": "JSON xato"}, status=400)
    raw_phones = data.get("phones") or []
    phones = {norm_phone(p) for p in raw_phones if norm_phone(p)}
    matched = []
    if phones:
        qs = Profile.objects.select_related("user").filter(phone__in=phones).exclude(user_id=request.user.id)
        for p in qs[:100]:
            matched.append({
                "id": str(p.user_id),
                "username": p.user.username,
                "uc_id": p.uc_id,
                "phone": p.phone,
            })
    # Fallback: show recent UzConnect users if phone contacts aren't matched yet
    others = []
    if not matched:
        for p in Profile.objects.select_related("user").exclude(user_id=request.user.id)[:30]:
            others.append({
                "id": str(p.user_id),
                "username": p.user.username,
                "uc_id": p.uc_id,
                "phone": p.phone,
            })
    return JsonResponse({"ok": True, "matched": matched, "others": others})

@login_required
@require_POST
def room_add_member(request, slug):
    room = get_object_or_404(Room, slug=slug)
    try:
        data = json.loads(request.body.decode("utf-8"))
    except Exception:
        data = request.POST
    ident = str(data.get("user") or data.get("username") or "").strip().lstrip("@")
    if not ident:
        return JsonResponse({"ok": False, "error": "Foydalanuvchi ko‘rsatilmagan"}, status=400)
    u = User.objects.filter(Q(username__iexact=ident) | Q(profile__uc_id__iexact=ident) | Q(id=ident if ident.isdigit() else -1)).first()
    if not u:
        return JsonResponse({"ok": False, "error": "Foydalanuvchi topilmadi"}, status=404)
    room.members.add(u)
    my_p = get_or_create_profile(request.user)
    my_p.friends.add(u)
    return JsonResponse({"ok": True, "username": u.username, "uc_id": f"UZ-{100000 + u.id}"})
