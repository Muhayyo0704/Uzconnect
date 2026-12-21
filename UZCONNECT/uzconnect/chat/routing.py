from django.urls import re_path
from . import consumers

websocket_urlpatterns = [
    re_path(r"^ws/notify/$", consumers.NotifyConsumer.as_asgi()),
    re_path(r"^ws/chat/(?P<room_slug>[-\w]+)/$", consumers.ChatConsumer.as_asgi()),
    re_path(r"^ws/live/(?P<live_id>[-\w]+)/$", consumers.LiveConsumer.as_asgi()),
    re_path(r"^ws/call/(?P<room_slug>[-\w]+)/$", consumers.CallConsumer.as_asgi()),
]
