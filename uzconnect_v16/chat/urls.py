from django.urls import path
from django.contrib.auth import views as auth
from . import views

urlpatterns = [
    path("healthz", views.healthz, name="healthz"),
    path("", views.home, name="home"),
    path("r/<int:room_id>/", views.home, name="room"),
    path("r/<int:room_id>/upload/", views.upload, name="upload"),
    path("img/<int:mid>/", views.img, name="img"),
    path("users/", views.users, name="users"),
    path("dm/<str:username>/", views.dm, name="dm"),
    path("group/", views.group, name="group"),
    path("r/<int:room_id>/members/", views.group_members, name="group_members"),
    path("r/<int:room_id>/members/add/", views.group_add, name="group_add"),
    path("r/<int:room_id>/members/<int:uid>/<str:act>/", views.group_member, name="group_member"),
    path("friends/", views.friends_page, name="friends"),
    path("friend/<str:username>/toggle/", views.friend_toggle, name="friend_toggle"),
    path("contacts/match/", views.contacts_match, name="contacts_match"),
    path("lang/<str:code>/", views.set_lang, name="set_lang"),
    # profil va sozlamalar
    path("u/<str:username>/", views.profile, name="profile"),
    path("avatar/<int:uid>/", views.avatar, name="avatar"),
    path("avatar/room/<int:rid>/", views.avatar_room, name="avatar_room"),
    path("presence/", views.presence, name="presence"),
    path("settings/", views.settings_page, name="settings"),
    path("settings/save/", views.settings_save, name="settings_save"),
    path("settings/avatar/", views.avatar_upload, name="avatar_upload"),
    path("settings/avatar/delete/", views.avatar_delete, name="avatar_delete"),
    path("settings/password/", views.PasswordView.as_view(), name="password"),
    # hikoyalar
    path("stories/", views.stories, name="stories"),
    path("story/upload/", views.story_upload, name="story_upload"),
    path("story/<int:sid>/media/", views.story_media, name="story_media"),
    path("story/<int:sid>/seen/", views.story_seen, name="story_seen"),
    path("story/<int:sid>/delete/", views.story_delete, name="story_delete"),
    # videolar
    path("videos/", views.videos, name="videos"),
    path("video/upload/", views.video_upload, name="video_upload"),
    path("video/<int:vid>/media/", views.video_media, name="video_media"),
    path("video/<int:vid>/like/", views.video_like, name="video_like"),
    path("video/<int:vid>/view/", views.video_view, name="video_view"),
    path("video/<int:vid>/comments/", views.video_comments, name="video_comments"),
    path("video/<int:vid>/delete/", views.video_delete, name="video_delete"),
    # jonli efir
    path("live/", views.live_list, name="live_list"),
    path("live/start/", views.live_start, name="live_start"),
    path("live/<int:live_id>/", views.live_room, name="live_room"),
    path("live/<int:live_id>/token/", views.live_token, name="live_token"),
    # PWA
    path("manifest.webmanifest", views.manifest, name="manifest"),
    path("sw.js", views.service_worker, name="sw"),
    path("register/", views.register, name="register"),
    path("login/", auth.LoginView.as_view(template_name="login.html"), name="login"),
    path("logout/", auth.LogoutView.as_view(), name="logout"),
]
