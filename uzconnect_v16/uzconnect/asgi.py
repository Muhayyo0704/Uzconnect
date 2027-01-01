import os
from django.core.asgi import get_asgi_application
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "uzconnect.settings")
django_asgi = get_asgi_application()

from channels.routing import ProtocolTypeRouter, URLRouter
from channels.auth import AuthMiddlewareStack
from channels.security.websocket import AllowedHostsOriginValidator
import chat.routing
from channels.db import database_sync_to_async


class PinSocket:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        from chat.lock import locked
        if await database_sync_to_async(lambda: locked(scope["user"], scope["session"]))():
            return await send({"type": "websocket.close"})
        return await self.app(scope, receive, send)

application = ProtocolTypeRouter({
    "http": django_asgi,
    "websocket": AllowedHostsOriginValidator(
        AuthMiddlewareStack(PinSocket(URLRouter(chat.routing.websocket_urlpatterns)))),
})
