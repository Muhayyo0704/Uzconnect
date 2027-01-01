import base64, hashlib, json, threading
from cryptography.hazmat.primitives import serialization as s
from cryptography.hazmat.primitives.asymmetric import ec
from django.conf import settings
from django.db import connection
from django.http import JsonResponse
from django.contrib.auth.decorators import login_required
from django.views.decorators.http import require_POST
from pywebpush import webpush, WebPushException
from .models import PushSub

_b = lambda x: base64.urlsafe_b64encode(x).rstrip(b"=").decode()
_n = int.from_bytes(hashlib.sha256(("vapid" + settings.SECRET_KEY).encode()).digest(), "big") % (2**255) + 1
_key = ec.derive_private_key(_n, ec.SECP256R1())
PRIVATE = _b(_n.to_bytes(32, "big"))
PUBLIC = _b(_key.public_key().public_bytes(s.Encoding.X962, s.PublicFormat.UncompressedPoint))


@login_required
def key(request):
    return JsonResponse({"key": PUBLIC})


@login_required
@require_POST
def subscribe(request):
    d = json.loads(request.body)
    if not str(d.get("endpoint", "")).startswith("https://"):
        return JsonResponse({"error": "bad"}, status=400)
    PushSub.objects.update_or_create(endpoint=d["endpoint"], defaults={"user": request.user, "data": d})
    return JsonResponse({"ok": True})


def _send(subs, body):
    for sub in subs:
        try:
            webpush(sub.data, body, vapid_private_key=PRIVATE, vapid_claims={"sub": "mailto:admin@uzconnect.uz"}, timeout=10)
        except WebPushException as e:
            if e.response is not None and e.response.status_code in (404, 410):
                sub.delete()
        except Exception:
            pass
    connection.close()


def notify(text, url, ids=None, skip=None):
    q = PushSub.objects.all() if ids is None else PushSub.objects.filter(user_id__in=ids)
    subs = list(q.exclude(user_id=skip))
    if subs:
        body = json.dumps({"title": "UzConnect", "body": text, "url": url})
        threading.Thread(target=_send, args=(subs, body), daemon=True).start()
