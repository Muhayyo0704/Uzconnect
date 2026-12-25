from datetime import timedelta
from django.conf import settings
from django.utils import timezone
from .models import Profile, Story


def is_premium(user_id):
    return Profile.objects.filter(user_id=user_id, premium_until__gt=timezone.now()).exists()


def live_limit(user_id):
    return settings.LIVE_LIMIT_SECONDS * (3 if is_premium(user_id) else 1)


def story_error(user):
    now = timezone.now()
    mine = Story.objects.filter(user=user)
    day = mine.filter(created__gte=now - timedelta(days=1)).count()
    if is_premium(user.id):
        return "Kunlik limit: 50 ta hikoya" if day >= 50 else ""
    if day >= 1:
        return "Bepul tarifda kuniga 1 ta hikoya"
    if mine.filter(created__gte=now - timedelta(days=7)).count() >= 5:
        return "Bepul tarifda haftasiga 5 ta hikoya"
    return ""
