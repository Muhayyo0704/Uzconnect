from django.conf import settings
from .i18n import texts


def rtc(request):
    lang = getattr(request, "lang", "uz")
    prof = getattr(request, "profile", None)
    return {"ice": settings.ICE_SERVERS, "live_max": settings.LIVE_MAX_VIEWERS, "T": texts(lang), "lang": lang,
            "theme": prof.theme if prof else "auto", "me_id": request.user.id if request.user.is_authenticated else 0,
            "sfu": bool(settings.LIVEKIT_URL and settings.LIVEKIT_API_KEY)}
