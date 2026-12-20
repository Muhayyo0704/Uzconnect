from django.conf import settings


def rtc(request):
    return {"ice": settings.ICE_SERVERS, "live_max": settings.LIVE_MAX_VIEWERS}
