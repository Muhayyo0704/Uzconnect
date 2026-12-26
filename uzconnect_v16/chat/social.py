import secrets

from django.utils.text import slugify
from django.contrib.auth.decorators import login_required
from django.contrib.auth.models import User
from django.http import HttpResponse
from django.shortcuts import get_object_or_404, redirect
from django.utils import timezone
from django.views.decorators.http import require_POST

from . import extra, privacy, push
from .models import AdminLog, Follow, Live, Message, Room, Story


RESERVED = {"admin", "settings", "videos", "live", "friends", "login", "logout", "register", "feed", "studio", "healthz", "join", "public", "check"}


@login_required
@require_POST
def follow(request, username):
    u = get_object_or_404(User, username=username)
    if u != request.user and not privacy.blocked(request.user, u):
        f, new = Follow.objects.get_or_create(follower=request.user, target=u,
                                              defaults={"approved": not privacy.of(u).private})
        if not new:
            f.delete()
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
