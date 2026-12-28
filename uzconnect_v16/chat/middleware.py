from django.utils import translation
from .i18n import LANGS
from .services import get_profile


class LangMiddleware:
    """Foydalanuvchi tilini (sozlamalardan yoki cookie'dan) aniqlaydi."""
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        request.profile = get_profile(request.user) if request.user.is_authenticated else None
        lang = request.profile.lang if request.profile else request.COOKIES.get("lang")
        request.lang = lang if lang in LANGS else "uz"
        translation.activate(request.lang)
        response = self.get_response(request)
        translation.deactivate()
        return response
