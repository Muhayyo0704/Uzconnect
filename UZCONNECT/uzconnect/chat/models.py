import time
import uuid
from django.db import models
from django.conf import settings

class Profile(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="profile")
    uc_id = models.CharField(max_length=24, unique=True, blank=True)
    phone = models.CharField(max_length=32, blank=True, default="")
    bio = models.CharField(max_length=240, blank=True, default="")
    avatar = models.ImageField(upload_to="avatars/", blank=True, null=True)
    lang = models.CharField(max_length=8, default="uz")
    theme = models.CharField(max_length=16, default="auto")
    online_privacy = models.CharField(max_length=16, default="everyone")
    live_privacy = models.CharField(max_length=16, default="everyone")
    allow_calls = models.BooleanField(default=True)
    last_seen = models.FloatField(default=0)
    friends = models.ManyToManyField(settings.AUTH_USER_MODEL, related_name="friend_profiles", blank=True)

    def save(self, *args, **kwargs):
        if not self.uc_id and self.user_id:
            self.uc_id = f"UZ-{100000 + int(self.user_id)}"
        super().save(*args, **kwargs)

class Room(models.Model):
    KIND_CHOICES = [("dm", "DM"), ("group", "Group"), ("channel", "Channel")]
    slug = models.SlugField(unique=True, max_length=80)
    title = models.CharField(max_length=120)
    kind = models.CharField(max_length=16, choices=KIND_CHOICES, default="group")
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="owned_rooms")
    members = models.ManyToManyField(settings.AUTH_USER_MODEL, related_name="chat_rooms", blank=True)
    admins = models.ManyToManyField(settings.AUTH_USER_MODEL, related_name="admin_rooms", blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

class Message(models.Model):
    KIND_CHOICES = [
        ("text", "Text"),
        ("image", "Image"),
        ("video", "Video"),
        ("gif", "GIF"),
        ("audio", "Audio"),
        ("circle", "Circle Video"),
        ("location", "Location"),
        ("file", "File"),
    ]
    room = models.ForeignKey(Room, on_delete=models.CASCADE, related_name="messages")
    sender = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="sent_messages")
    kind = models.CharField(max_length=16, choices=KIND_CHOICES, default="text")
    text = models.TextField(blank=True, default="")
    media = models.FileField(upload_to="chat_media/", blank=True, null=True)
    lat = models.FloatField(null=True, blank=True)
    lng = models.FloatField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

class Story(models.Model):
    KIND_CHOICES = [("image", "Image"), ("video", "Video")]
    uid = models.CharField(max_length=32, unique=True, default="")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="stories")
    kind = models.CharField(max_length=16, choices=KIND_CHOICES, default="image")
    media = models.FileField(upload_to="stories/")
    caption = models.CharField(max_length=200, blank=True, default="")
    effect = models.CharField(max_length=32, blank=True, default="clear")
    visibility = models.CharField(max_length=16, default="friends")
    created_at = models.FloatField(default=time.time)
    viewers = models.ManyToManyField(settings.AUTH_USER_MODEL, related_name="viewed_stories", blank=True)

    def save(self, *args, **kwargs):
        if not self.uid:
            self.uid = uuid.uuid4().hex[:12]
        super().save(*args, **kwargs)

class VideoPost(models.Model):
    VIS_CHOICES = [("public", "Public"), ("friends", "Friends")]
    uid = models.CharField(max_length=32, unique=True, default="")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="video_posts")
    title = models.CharField(max_length=140, blank=True, default="20s Video")
    video = models.FileField(upload_to="videos/")
    effect = models.CharField(max_length=32, blank=True, default="clear")
    visibility = models.CharField(max_length=16, choices=VIS_CHOICES, default="public")
    created_at = models.DateTimeField(auto_now_add=True)

    def save(self, *args, **kwargs):
        if not self.uid:
            self.uid = uuid.uuid4().hex[:12]
        super().save(*args, **kwargs)

class LiveRoom(models.Model):
    uid = models.CharField(max_length=32, unique=True, default="")
    host = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="live_rooms")
    title = models.CharField(max_length=120, default="Jonli efir")
    likes = models.IntegerField(default=0)
    is_active = models.BooleanField(default=True)
    created_at = models.FloatField(default=time.time)

    def save(self, *args, **kwargs):
        if not self.uid:
            self.uid = uuid.uuid4().hex[:10]
        super().save(*args, **kwargs)


class VideoLike(models.Model):
    video = models.ForeignKey(VideoPost, on_delete=models.CASCADE, related_name="likes")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ("video", "user")

class VideoComment(models.Model):
    video = models.ForeignKey(VideoPost, on_delete=models.CASCADE, related_name="comments")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    text = models.CharField(max_length=300)
    created_at = models.DateTimeField(auto_now_add=True)

class VideoView(models.Model):
    video = models.ForeignKey(VideoPost, on_delete=models.CASCADE, related_name="views")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ("video", "user")
