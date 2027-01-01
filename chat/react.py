from django.contrib.auth.decorators import login_required
from django.http import JsonResponse
from django.shortcuts import get_object_or_404
from django.views.decorators.http import require_POST

from .models import Message, Reaction


@login_required
@require_POST
def react(request, mid):
    m = get_object_or_404(Message, id=mid, room__members=request.user)
    e = request.POST.get("emoji")
    if e not in Reaction.EMOJI:
        return JsonResponse({"error": "bad"}, status=400)
    old = Reaction.objects.filter(message=m, user=request.user).first()
    if old and old.emoji == e:
        old.delete()  # qayta bosilsa olib tashlanadi
    else:
        Reaction.objects.update_or_create(message=m, user=request.user, defaults={"emoji": e})
    return JsonResponse({"ok": True})


@login_required
def room_reactions(request, room_id):
    out = {}
    for mid, e in Reaction.objects.filter(message__room_id=room_id, message__room__members=request.user).values_list("message_id", "emoji"):
        out.setdefault(mid, {}).setdefault(e, 0)
        out[mid][e] += 1
    return JsonResponse({"items": out})
