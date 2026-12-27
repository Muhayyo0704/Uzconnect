from django.urls import re_path
from .consumers import ChatConsumer, NotifyConsumer, LiveConsumer, GroupCallConsumer
from .davra import DavraConsumer

websocket_urlpatterns = [
    re_path(r"^ws/davra/(?P<did>\d+)/$", DavraConsumer.as_asgi()),
    re_path(r"^ws/chat/(?P<room_id>\d+)/$", ChatConsumer.as_asgi()),
    re_path(r"^ws/live/(?P<live_id>\d+)/$", LiveConsumer.as_asgi()),
    re_path(r"^ws/notify/$", NotifyConsumer.as_asgi()),
    re_path(r"ws/gcall/(?P<room_id>\d+)/$", GroupCallConsumer.as_asgi()),
]
