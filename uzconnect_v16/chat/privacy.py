from django.contrib import messages
from django.contrib.auth import logout
from django.contrib.auth.decorators import login_required
from django.contrib.auth.models import User
from django.db.models import Q
from django.http import JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.views.decorators.http import require_POST

from .models import Follow, Friend, Privacy, Relation, Saved, Video, VideoComment, VideoLike


def of(user):
    return Privacy.objects.filter(user=user).first() or Privacy(user=user)


def is_friend(owner, other):
    return Friend.objects.filter(user=owner, friend=other).exists()


def blocked(a, b):
    return Relation.objects.filter(Q(user=a, other=b) | Q(user=b, other=a), kind="block").exists()


def allowed(rule, owner, other):
    return owner.id == other.id or rule == "all" or (rule == "friends" and is_friend(owner, other))


def may_message(sender, to):
    return not blocked(sender, to) and allowed(of(to).msg, to, sender)


def hidden_ids(me):
    """Kontenti menga ko'rinmaydiganlar: bloklar, ovozi o'chirilganlar, yopiq akkauntlar."""
    ids = set(Relation.objects.filter(user=me).values_list("other_id", flat=True))
    ids |= set(Relation.objects.filter(other=me, kind="block").values_list("user_id", flat=True))
    private = set(Privacy.objects.filter(private=True).exclude(user=me).values_list("user_id", flat=True))
    ok = set(Friend.objects.filter(friend=me).values_list("user_id", flat=True))
    ok |= set(Follow.objects.filter(follower=me, approved=True).values_list("target_id", flat=True))
    return ids | (private - ok)


def can_see(me, owner):
    return me.id == owner.id or (not blocked(me, owner) and (not of(owner).private or is_friend(owner, me)
                                                        or Follow.objects.filter(follower=me, target=owner, approved=True).exists()))


def comment_error(me, owner, text):
    p = of(owner)
    if not can_see(me, owner) or not allowed(p.comments, owner, me):
        return "Izoh yozish cheklangan"
    if me.id != owner.id and any(w.strip().lower() in text.lower() for w in p.words.split(",") if w.strip()):
        return "Izohda taqiqlangan so‘z bor"
    return ""


@login_required
def page(request):
    me = request.user
    p, _ = Privacy.objects.get_or_create(user=me)
    if request.method == "POST":
        P = request.POST
        act = P.get("act")
        if act == "privacy":
            p.private = "private" in P
            p.hide_likes = "hide_likes" in P
            p.msg = P.get("msg") if P.get("msg") in dict(Privacy.WHO) else "all"
            p.comments = P.get("comments") if P.get("comments") in dict(Privacy.WHO) else "all"
            p.words = P.get("words", "")[:1000]
            p.save()
            messages.success(request, "Saqlandi")
        elif act in ("block", "mute"):
            u = User.objects.filter(username__iexact=P.get("username", "").strip().lstrip("@")).exclude(id=me.id).first()
            if u:
                Relation.objects.get_or_create(user=me, other=u, kind=act)
            else:
                messages.error(request, "Foydalanuvchi topilmadi")
        elif act == "remove":
            me.relations.filter(id=P.get("id") if P.get("id", "").isdecimal() else 0).delete()
        elif act == "delete":
            if me.is_superuser or not me.check_password(P.get("password", "")):
                messages.error(request, "Parol noto‘g‘ri yoki bu akkauntni o‘chirib bo‘lmaydi")
            else:
                User.objects.filter(bot__owner=me).delete()
                logout(request)
                me.delete()
                return redirect("login")
        return redirect("privacy")
    hidden = hidden_ids(me)
    return render(request, "privacy.html", {
        "p": p, "who": Privacy.WHO, "rels": me.relations.select_related("other"),
        "saved": me.saved.exclude(video__user_id__in=hidden).select_related("video__user").defer("video__data"),
        "likes": VideoLike.objects.filter(user=me).select_related("video__user").defer("video__data").order_by("-id")[:20],
        "comments": VideoComment.objects.filter(user=me).select_related("video__user").defer("video__data").order_by("-created")[:20]})


@login_required
@require_POST
def save_video(request, vid):
    v = get_object_or_404(Video.objects.defer("data"), id=vid)
    obj, new = Saved.objects.get_or_create(user=request.user, video=v)
    if not new:
        obj.delete()
    return JsonResponse({"saved": new})
