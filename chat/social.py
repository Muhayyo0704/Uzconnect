import secrets

from django.utils.text import slugify
from django.contrib.auth.decorators import login_required
from django.contrib.auth.models import User
from django.http import HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.utils import timezone
from django.views.decorators.http import require_POST

from . import extra, privacy, push
from .models import AdminLog, StoryComment, StoryLike, Video, Follow, Live, Message, Room, Story


RESERVED = {"admin", "settings", "videos", "live", "friends", "login", "logout", "api", "bots", "b", "pin", "davra", "ai", "apk", "register", "feed", "studio", "healthz", "join", "public", "check"}


@login_required
@require_POST
def follow(request, username):
    u = get_object_or_404(User, username=username)
    if u != request.user and not privacy.blocked(request.user, u):
        f, new = Follow.objects.get_or_create(follower=request.user, target=u,
                                              defaults={"approved": not privacy.of(u).private})
        if not new:
            f.delete()
        if request.headers.get("X-Requested-With") == "fetch":
            return JsonResponse({"on": new})
    return redirect("profile", username=u.username)


@login_required
@require_POST
def follow_answer(request, fid):
    f = get_object_or_404(Follow, id=fid, target=request.user, approved=False)
    if request.POST.get("ok") == "1":
        f.approved = True
        f.save()
    else:
        f.delete()
    return redirect("profile", username=request.user.username)


def _admin_group(user, room_id):
    room = get_object_or_404(user.rooms, id=room_id, is_group=True)
    return room if room.is_admin(user) else None


@login_required
@require_POST
def group_media(request, room_id):
    """Guruh rasmi yoki guruh hikoyasi: faqat egasi va adminlar."""
    room = _admin_group(request.user, room_id)
    f = request.FILES.get("media")
    if not room or not f:
        return HttpResponse(status=403)
    t = f.content_type
    if not room.has(request.user, "story" if request.POST.get("what") == "story" else "info"):
        return HttpResponse(status=403)
    image = t in ("image/jpeg", "image/png", "image/webp") and f.size <= 8 * 1024 * 1024
    video = t in ("video/mp4", "video/webm", "video/quicktime", "video/3gpp") and f.size <= 60 * 1024 * 1024
    if request.POST.get("what") == "photo" and image:
        room.photo, room.photo_type = f.read(), t
        room.save(update_fields=["photo", "photo_type"])
    elif request.POST.get("what") == "story" and (image or video):
        Story.objects.create(user=request.user, room=room, kind="image" if image else "video", data=f.read(),
                             content_type=t, caption=request.POST.get("caption", "").strip()[:200])
    else:
        return HttpResponse("Fayl turi yoki hajmi mos emas", status=400)
    return redirect("group_manage", room_id=room.id)


@login_required
def group_photo(request, room_id):
    room = get_object_or_404(Room, id=room_id, is_group=True)
    if not (room.is_public or room.members.filter(id=request.user.id).exists()) or not room.photo:
        return HttpResponse(status=404)
    return HttpResponse(bytes(room.photo), content_type=room.photo_type)


@login_required
@require_POST
def group_live(request, room_id):
    room = _admin_group(request.user, room_id)
    if not room or not room.has(request.user, "live") or extra.live_ban_until(request.user):
        return HttpResponse("Efir ochishga ruxsat yo'q", status=403)
    Live.objects.filter(host=request.user, ended__isnull=True).update(ended=timezone.now(), connected=False)
    live = Live.objects.create(host=request.user, room=room, title=room.name[:80],
                               public=request.POST.get("who") == "all")
    Message.objects.create(room=room, sender=request.user, text=f"🔴 Jonli efir: {request.build_absolute_uri(f'/live/{live.id}/')}")
    ids = list(room.members.values_list("id", flat=True))
    push.notify(f"{room.name}: jonli efir boshlandi", f"/live/{live.id}/", ids=ids, skip=request.user.id)
    return redirect("live_room", live_id=live.id)


@login_required
@require_POST
def channel_create(request):
    name = request.POST.get("name", "").strip()[:80]
    if not name:
        return redirect("home")
    base = slugify(name, allow_unicode=True)[:40] or "kanal"
    handle, n = base, 1
    while len(handle) < 3 or handle in RESERVED or Room.objects.filter(handle=handle).exists():
        n += 1
        handle = f"{base}-{n}"
    room = Room.objects.create(name=name, is_group=True, is_channel=True, only_admins=True, is_public=True,
                               owner=request.user, handle=handle, invite=secrets.token_urlsafe(16),
                               about=request.POST.get("about", "").strip()[:255])
    room.members.add(request.user)
    room.admins.add(request.user)
    return redirect("room", room_id=room.id)


@login_required
@require_POST
def group_bio(request, room_id):
    room = _admin_group(request.user, room_id)
    if not room or not room.has(request.user, "info"):
        return HttpResponse(status=403)
    room.name = request.POST.get("name", "").strip()[:80] or room.name
    room.about = request.POST.get("about", "").strip()[:255]
    room.hide_members = "hide_members" in request.POST
    room.save(update_fields=["name", "about", "hide_members"])
    return redirect("group_manage", room_id=room.id)


ACTIONS = {"link": "yangi havola yaratdi", "handle": "nomli havolani o‘zgartirdi", "perms": "ruxsatlarni o‘zgartirdi",
           "pin": "xabar qadadi", "promote": "admin tayinladi", "demote": "adminlikdan oldi", "kick": "chiqarib blokladi",
           "rights": "admin huquqlarini o‘zgartirdi", "unban": "blokdan chiqardi", "transfer": "egalikni topshirdi",
           "photo": "rasmni almashtirdi", "story": "hikoya joyladi", "bio": "nomi yoki bioni o‘zgartirdi",
           "live": "jonli efir boshladi", "add": "a’zo qo‘shdi", "member": "a’zo holatini o‘zgartirdi"}


def audit(view, kind=None):
    """Muvaffaqiyatli boshqaruv amalini jurnalga yozadi."""
    def inner(request, room_id, **kw):
        resp = view(request, room_id=room_id, **kw)
        errors = [m for m in getattr(request._messages, "_queued_messages", []) if m.level >= 40]
        if request.method == "POST" and resp.status_code < 400 and not errors and Room.objects.filter(id=room_id).exists():
            act = kind or request.POST.get("act") or request.POST.get("what")
            uid = str(kw.get("uid") or request.POST.get("user") or "")
            target = User.objects.filter(id=uid).first() if uid.isdecimal() else None
            name = target.username if target else request.POST.get("username", "").lstrip("@")
            if act in ACTIONS:
                AdminLog.objects.create(room_id=room_id, user=request.user,
                                        text=(ACTIONS[act] + (f": @{name}" if name else ""))[:120])
        return resp
    return inner


@login_required
def story_react(request, sid):
    from .views import _visible_story
    me = request.user
    s = _visible_story(me, sid) and Story.objects.defer("data").select_related("user", "room").get(id=sid)
    if not s or (not s.room_id and not privacy.can_see(me, s.user)):
        return HttpResponse(status=404)
    mine = s.user_id == me.id or bool(s.room_id and s.room.is_admin(me))
    if request.method == "POST":
        act, text = request.POST.get("act"), request.POST.get("text", "").strip()[:300]
        if act == "like":
            like, new = StoryLike.objects.get_or_create(story=s, user=me)
            if not new:
                like.delete()
        elif act == "comment" and text:
            err = privacy.comment_error(me, s.user, text)
            if err:
                return JsonResponse({"error": err}, status=403)
            StoryComment.objects.create(story=s, user=me, text=text)
        elif act == "uncomment" and request.POST.get("id", "").isdecimal():
            q = s.comments.filter(id=request.POST["id"])
            (q if mine else q.filter(user=me)).delete()
        elif act == "edit" and mine:
            s.caption = text[:200]
            s.save(update_fields=["caption"])
        elif act == "delete" and mine:
            s.delete()
            return JsonResponse({"deleted": True})
    return JsonResponse({"mine": mine, "likes": s.likes.count(), "liked": s.likes.filter(user=me).exists(),
                         "comments": [{"id": c.id, "user": c.user.username, "text": c.text, "del": mine or c.user_id == me.id}
                                      for c in s.comments.select_related("user").order_by("created")[:100]]})


@login_required
@require_POST
def video_edit(request, vid):
    v = get_object_or_404(Video.objects.defer("data"), id=vid, user=request.user)
    v.caption = request.POST.get("caption", "").strip()[:200]
    v.save(update_fields=["caption"])
    return JsonResponse({"caption": v.caption})


@login_required
def group_info(request, room_id):
    room = get_object_or_404(request.user.rooms.defer("photo"), id=room_id, is_group=True)
    path = f"/{room.handle}/" if room.handle else ""
    msgs = list(room.messages.exclude(hidden=request.user).order_by("-created")[:2000])
    groups = [("🖼", "Rasmlar", "image", [m for m in msgs if m.has_image and m.kind not in ("video", "audio", "file")]),
              ("🎬", "Videolar", "video", [m for m in msgs if m.has_image and m.kind == "video"]),
              ("📄", "Fayllar", "file", [m for m in msgs if m.has_image and m.kind == "file"]),
              ("🎧", "Audio va ovozli xabarlar", "audio", [m for m in msgs if m.has_image and m.kind == "audio"]),
              ("🔗", "Havolalar", "link", [m for m in msgs if "http://" in m.text or "https://" in m.text])]
    return render(request, "info.html", {"room": room, "n": room.members.count(), "admin": room.is_admin(request.user),
                                          "has_photo": Room.objects.filter(id=room.id).exclude(photo=b"").exists(),
                                          "link": request.build_absolute_uri(path) if path else "",
                                          "groups": groups, "can_story": room.has(request.user, "story")})
