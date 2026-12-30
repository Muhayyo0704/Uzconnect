import os
import dj_database_url
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
SECRET_KEY = os.environ.get("SECRET_KEY", "dev-only-change-me")
DEBUG = os.environ.get("DEBUG", "1") == "1"
ALLOWED_HOSTS = ["*"]

_hosts = [os.environ.get("RENDER_EXTERNAL_HOSTNAME"), os.environ.get("CUSTOM_DOMAIN")]
CSRF_TRUSTED_ORIGINS = [f"https://{h}" for h in _hosts if h] + [
    "https://*.onrender.com",
    "https://uzconnect.uz",
    "https://www.uzconnect.uz",
]

INSTALLED_APPS = [
    "daphne",
    "django.contrib.admin", "django.contrib.auth", "django.contrib.contenttypes",
    "django.contrib.sessions", "django.contrib.messages", "django.contrib.staticfiles",
    "channels", "chat",
]
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "chat.middleware.LangMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
]
ROOT_URLCONF = "uzconnect.urls"
TEMPLATES = [{
    "BACKEND": "django.template.backends.django.DjangoTemplates",
    "DIRS": [BASE_DIR / "templates"], "APP_DIRS": True,
    "OPTIONS": {"context_processors": [
        "django.template.context_processors.request",
        "django.contrib.auth.context_processors.auth",
        "django.contrib.messages.context_processors.messages",
        "chat.context.rtc",
    ]},
}]
ASGI_APPLICATION = "uzconnect.asgi.application"
DATABASES = {"default": dj_database_url.config(
    default=f"sqlite:///{BASE_DIR / 'db.sqlite3'}", conn_max_age=0)}

# REDIS_URL noto'g'ri yoki o'chiq bo'lsa, WebSocket yiqilmasligi uchun xotiradagi rejimga o'tiladi
REDIS_STATE = "yo'q"
CHANNEL_LAYERS = {"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}
if os.environ.get("REDIS_URL"):
    try:
        import redis
        redis.from_url(os.environ["REDIS_URL"], socket_connect_timeout=3, socket_timeout=3).ping()
        CHANNEL_LAYERS = {"default": {"BACKEND": "channels_redis.core.RedisChannelLayer",
                                      "CONFIG": {"hosts": [os.environ["REDIS_URL"]]}}}
        REDIS_STATE = "ishlayapti"
    except Exception as e:
        REDIS_STATE = "XATO (" + type(e).__name__ + "), ishlatilmayapti"

AUTH_PASSWORD_VALIDATORS = [{"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator",
                             "OPTIONS": {"min_length": 6}}]
LANGUAGE_CODE = "uz"
LANGUAGES = [("uz", "O'zbekcha"), ("ru", "Русский"), ("en", "English")]
TIME_ZONE = "Asia/Tashkent"
USE_I18N = True
USE_TZ = True
STATIC_URL = "/static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
STATICFILES_DIRS = [BASE_DIR / "static"]
STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    "staticfiles": {"BACKEND": "whitenoise.storage.CompressedStaticFilesStorage"},
}
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
LOGIN_URL = "login"
LOGIN_REDIRECT_URL = "home"
LOGOUT_REDIRECT_URL = "login"

# --- WebRTC (qo'ng'iroq va jonli efir) ---
ICE_SERVERS = [{"urls": ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"]}]
if os.environ.get("TURN_URL"):  # ixtiyoriy: qiyin tarmoqlarda aloqa uchun TURN server
    ICE_SERVERS.append({"urls": os.environ["TURN_URL"].split(","),
                        "username": os.environ.get("TURN_USER", ""),
                        "credential": os.environ.get("TURN_PASS", "")})
LIVE_MAX_VIEWERS = int(os.environ.get("LIVE_MAX_VIEWERS", "8"))
if not DEBUG:
    # Render / Cloudflare HTTPS ortida turadi
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
    if os.environ.get("SECURE_COOKIES", "1") == "1":  # HTTPS'siz serverda sinash uchun SECURE_COOKIES=0
        SESSION_COOKIE_SECURE = True
        CSRF_COOKIE_SECURE = True

# --- Jonli efir ---
LIVE_LIMIT_SECONDS = 3600  # bitta efir ko'pi bilan 1 soat
# Ko'plab tomoshabin uchun LiveKit (https://livekit.io, bepul reja bor). O'zgaruvchilar bo'sh bo'lsa,
# efir oddiy rejimda ishlaydi (8 tomoshabingacha).
LIVEKIT_URL = os.environ.get("LIVEKIT_URL", "")
LIVEKIT_API_KEY = os.environ.get("LIVEKIT_API_KEY", "")
LIVEKIT_API_SECRET = os.environ.get("LIVEKIT_API_SECRET", "")

# To'lov rekvizitlari (Render'da PAY_DETAILS o'zgaruvchisi bilan almashtirish mumkin)
import os
PAY_DETAILS = os.environ.get("PAY_DETAILS", "InfinBANK, MFO 01041, Muhayyo Sharifova, hisob raqami 22618840762554034710 (USD)")
