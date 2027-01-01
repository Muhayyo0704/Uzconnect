from datetime import timedelta
from django.conf import settings
from django.utils import timezone
from .models import Profile, Story


def is_premium(user_id):
    return Profile.objects.filter(user_id=user_id, premium_until__gt=timezone.now()).exists()


def live_limit(user_id):
    pro = Profile.objects.filter(user_id=user_id, pro_until__gt=timezone.now()).exists()
    return settings.LIVE_LIMIT_SECONDS * (6 if pro else 3 if is_premium(user_id) else 1)


def story_error(user):
    return ""
