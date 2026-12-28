from . import davra, extra, privacy, social
from django.urls import path
from django.contrib.auth import views as auth
from . import click, payme, views

urlpatterns = [
    path("msg/<int:mid>/delete/", views.message_delete, name="message_delete"),
    path("feed/", views.feed, name="feed"),
    path("studio/", views.studio, name="studio"),
    path("push/key/", views.push.key, name="push_key"),
    path("push/subscribe/", views.push.subscribe, name="push_sub"),
    path("healthz", views.healthz, name="healthz"),
    path("", views.home, name="home"),
    path("r/<int:room_id>/", views.home, name="room"),
    path("r/<int:room_id>/remove/", views.room_remove, name="room_remove"),
    path("r/<int:room_id>/upload/", views.upload, name="upload"),
    path("img/<int:mid>/", views.img, name="img"),
    path("users/", views.users, name="users"),
    path("dm/<str:username>/", views.dm, name="dm"),
    path("group/", views.group, name="group"),
    path("r/<int:room_id>/members/", views.group_members, name="group_members"),
    path("r/<int:room_id>/members/add/", social.audit(views.group_add, "add"), name="group_add"),
    path("r/<int:room_id>/members/<int:uid>/<str:act>/", social.audit(views.group_member, "member"), name="group_member"),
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
    path("payments/invoice/<str:number>/", views.invoice_detail, name="invoice_detail"),
]
