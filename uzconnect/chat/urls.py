from django.urls import path
from django.contrib.auth import views as auth
from . import views

urlpatterns = [
    path("", views.home, name="home"),
    path("r/<int:room_id>/", views.home, name="room"),
    path("r/<int:room_id>/upload/", views.upload, name="upload"),
    path("img/<int:mid>/", views.img, name="img"),
    path("users/", views.users, name="users"),
    path("dm/<str:username>/", views.dm, name="dm"),
    path("group/", views.group, name="group"),
    # hikoyalar
    path("stories/", views.stories, name="stories"),
    path("story/upload/", views.story_upload, name="story_upload"),
    path("story/<int:sid>/media/", views.story_media, name="story_media"),
    path("story/<int:sid>/seen/", views.story_seen, name="story_seen"),
    path("story/<int:sid>/delete/", views.story_delete, name="story_delete"),
    # jonli efir
    path("live/", views.live_list, name="live_list"),
    path("live/start/", views.live_start, name="live_start"),
    path("live/<int:live_id>/", views.live_room, name="live_room"),
    # PWA
    path("manifest.webmanifest", views.manifest, name="manifest"),
    path("sw.js", views.service_worker, name="sw"),
    path("register/", views.register, name="register"),
    path("login/", auth.LoginView.as_view(template_name="login.html"), name="login"),
    path("logout/", auth.LogoutView.as_view(), name="logout"),
]
