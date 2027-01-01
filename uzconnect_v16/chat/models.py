import logging
from datetime import timedelta

from django.conf import settings
from django.utils import timezone
from django.utils.text import slugify
from django.db import models, transaction
from django.db.models.signals import post_delete
from django.dispatch import receiver

from . import storage


class Room(models.Model):
    is_channel = models.BooleanField(default=False)
    hide_members = models.BooleanField(default=False)
    photo = models.BinaryField(blank=True, default=b"")
    photo_type = models.CharField(max_length=20, blank=True)
    name = models.CharField(max_length=80, blank=True)
    is_group = models.BooleanField(default=False)
    hidden_for = models.ManyToManyField(settings.AUTH_USER_MODEL, related_name="hidden_rooms", blank=True)
    members = models.ManyToManyField(settings.AUTH_USER_MODEL, related_name="rooms")
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL,
                              related_name="owned_rooms")
    admins = models.ManyToManyField(settings.AUTH_USER_MODEL, related_name="admin_rooms", blank=True)
    created = models.DateTimeField(auto_now_add=True)
    invite = models.CharField(max_length=32, blank=True, db_index=True)
    only_admins = models.BooleanField(default=False)
    banned = models.ManyToManyField(settings.AUTH_USER_MODEL, related_name="banned_rooms", blank=True)

    is_public = models.BooleanField(default=False)
    media = models.BooleanField(default=True)          # a'zolar fayl yubora oladimi
    members_add = models.BooleanField(default=False)   # a'zolar odam qo'sha oladimi
    slow = models.PositiveIntegerField(default=0)      # sekin rejim, soniya
    pinned = models.TextField(blank=True)
    handle = models.SlugField(max_length=60, unique=True, null=True, blank=True, allow_unicode=True)
    about = models.CharField(max_length=255, blank=True)
    links = models.BooleanField(default=True)
    rights = models.JSONField(default=dict, blank=True)

    RIGHTS = [("info", "Guruh ma'lumotlarini o'zgartirish"), ("delete", "Xabarlarni o'chirish"),
              ("ban", "A'zolarni chiqarish"), ("add", "Odam qo'shish va havola"), ("pin", "Xabar qadash"),
              ("admins", "Admin tayinlash"), ("story", "Hikoya joylash"), ("live", "Jonli efir ochish")]
    LIMITS = {True: 1_000_000, False: 300_000}  # premium egada / bepul
    CHANNEL_LIMIT = 5_000_000

    @property
    def slug(self):
        return slugify(self.name, allow_unicode=True) or "guruh"

    def has(self, user, right):
        if self.owner_id == user.id:
            return True
        if not self.admins.filter(id=user.id).exists():
            return False
        return right in self.rights.get(str(user.id), ["info", "delete", "ban", "add", "pin", "story", "live"])

    def is_full(self):
        return self.members.count() >= (self.CHANNEL_LIMIT if self.is_channel else self.LIMITS[Profile.objects.filter(user_id=self.owner_id, premium_until__gt=timezone.now()).exists()])

    def can_write(self, user):
        if not self.is_group:
            from . import privacy
            if not all(privacy.may_message(user, o) for o in self.members.exclude(id=user.id)):
                return False
        return self._can_write(user)

    def _can_write(self, user):
        if not self.is_group or self.is_admin(user):
            return True
        if self.only_admins:
            return False
        return not (self.slow and self.messages.filter(
            sender=user, created__gt=timezone.now() - timedelta(seconds=self.slow)).exists())

    def is_admin(self, user):
        return self.owner_id == user.id or self.admins.filter(id=user.id).exists()

    def title_for(self, user):
        if self.is_group:
            return self.name
        other = self.members.exclude(id=user.id).first()
        return other.username if other else "Men"


class Message(models.Model):
    room = models.ForeignKey(Room, on_delete=models.CASCADE, related_name="messages")
    sender = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    text = models.TextField(max_length=2000, blank=True)
    has_image = models.BooleanField(default=False)
    kind = models.CharField(max_length=5, blank=True)
    filename = models.CharField(max_length=120, blank=True)
    created = models.DateTimeField(auto_now_add=True)
    edited = models.BooleanField(default=False)
    hidden = models.ManyToManyField(settings.AUTH_USER_MODEL, related_name="hidden_messages", blank=True)

    class Meta:
        ordering = ["created"]

    def save(self, *a, **kw):
        new = self._state.adding
        super().save(*a, **kw)
        if new and not self.room.is_group:  # bot avtomatik javobi
            from .bots import on_message
            on_message(self)
        if new:  # yangi xabar kelsa, o'chirilgan chat qayta ko'rinadi
            self.room.hidden_for.clear()


class Attachment(models.Model):
    """Rasm bazada saqlanadi (Render'da disk vaqtinchalik, baza esa doimiy)."""
    message = models.OneToOneField(Message, on_delete=models.CASCADE, related_name="attachment")
    data = models.BinaryField()
    content_type = models.CharField(max_length=40)


class ReadState(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    room = models.ForeignKey(Room, on_delete=models.CASCADE)
    last_read = models.BigIntegerField(default=0)

    class Meta:
        unique_together = ("user", "room")


class Story(models.Model):
    """24 soatlik hikoya (rasm yoki qisqa video). Fayl bazada saqlanadi."""
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="stories")
    room = models.ForeignKey("Room", null=True, blank=True, on_delete=models.CASCADE, related_name="stories")
    kind = models.CharField(max_length=5)
    data = models.BinaryField()
    content_type = models.CharField(max_length=40)
    caption = models.CharField(max_length=200, blank=True)
    created = models.DateTimeField(auto_now_add=True)


class StoryView(models.Model):
    story = models.ForeignKey(Story, on_delete=models.CASCADE, related_name="views")
    viewer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    created = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ("story", "viewer")


class Live(models.Model):
    host = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="lives")
    title = models.CharField(max_length=80)
    room = models.ForeignKey("Room", null=True, blank=True, on_delete=models.CASCADE, related_name="lives")
    public = models.BooleanField(default=True)
    started = models.DateTimeField(auto_now_add=True)
    connected = models.BooleanField(default=False)
    ended = models.DateTimeField(null=True, blank=True)
    likes = models.PositiveIntegerField(default=0)
    viewers = models.PositiveIntegerField(default=0)


class LiveHeart(models.Model):
    """Har bir tomoshabin bitta efirga ko'pi bilan 100 ta yurak yubora oladi."""
    live = models.ForeignKey(Live, on_delete=models.CASCADE, related_name="hearts")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    n = models.PositiveIntegerField(default=0)

    class Meta:
        unique_together = ("live", "user")


class Profile(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="profile")
    avatar = models.BinaryField(null=True, blank=True, editable=False)
    avatar_type = models.CharField(max_length=20, blank=True)
    avatar_v = models.PositiveIntegerField(default=0)
    bio = models.CharField(max_length=160, blank=True)
    phone = models.CharField(max_length=16, blank=True, db_index=True)
    ads = models.BooleanField(default=True)
    lang = models.CharField(max_length=2, default="uz")
    theme = models.CharField(max_length=5, default="auto")            # auto | light | dark
    live_audience = models.CharField(max_length=8, default="all")      # all | friends
    online_visibility = models.CharField(max_length=8, default="all")  # all | friends | nobody
    allow_calls = models.BooleanField(default=True)
    online_until = models.DateTimeField(null=True, blank=True)
    last_seen = models.DateTimeField(null=True, blank=True)
    birth_year = models.PositiveSmallIntegerField(null=True, blank=True)
    pin = models.CharField(max_length=128, blank=True)
    pin_fails = models.PositiveSmallIntegerField(default=0)
    pro_until = models.DateTimeField(null=True, blank=True)
    premium_until = models.DateTimeField(null=True, blank=True)


class Video(models.Model):
    """Qisqa videolar. Fayl bazada saqlanadi."""
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="videos")
    data = models.BinaryField()
    content_type = models.CharField(max_length=40)
    caption = models.CharField(max_length=200, blank=True)
    views = models.PositiveIntegerField(default=0)
    file_key = models.CharField(max_length=80, blank=True)
    series = models.CharField(max_length=80, blank=True)
    episode = models.PositiveSmallIntegerField(default=0)
    created = models.DateTimeField(auto_now_add=True)


class Friend(models.Model):
    """user → friend: «user» uni do'st qilib qo'shgan."""
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="friend_links")
    friend = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="friend_of")
    created = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ("user", "friend")


class VideoLike(models.Model):
    video = models.ForeignKey(Video, on_delete=models.CASCADE, related_name="likes")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)

    class Meta:
        unique_together = ("video", "user")


class VideoComment(models.Model):
    video = models.ForeignKey(Video, on_delete=models.CASCADE, related_name="comments")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    text = models.CharField(max_length=300)
    created = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created"]


class PushSub(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    endpoint = models.TextField(unique=True)
    data = models.JSONField()


class Order(models.Model):
    KINDS = [("month", "Premium 1 oy - $10"), ("year", "Premium 1 yil - $100"), ("ad", "Reklama 1 video - $1")]
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="orders")
    kind = models.CharField(max_length=5, choices=KINDS)
    video = models.ForeignKey(Video, null=True, blank=True, on_delete=models.CASCADE)
    receipt = models.BinaryField(default=b"", blank=True)
    receipt_type = models.CharField(max_length=40, blank=True)
    amount = models.PositiveIntegerField(default=0)        # so'm
    click_id = models.BigIntegerField(null=True, blank=True)
    cancelled = models.BooleanField(default=False)
    payme_id = models.CharField(max_length=40, blank=True, db_index=True)
    payme_time = models.BigIntegerField(default=0)
    perform_time = models.BigIntegerField(default=0)
    cancel_time = models.BigIntegerField(default=0)
    reason = models.SmallIntegerField(null=True, blank=True)
    approved = models.DateTimeField(null=True, blank=True)
    created = models.DateTimeField(auto_now_add=True)


@receiver(post_delete, sender=Video)
def remove_video_file(sender, instance, **kwargs):
    if instance.file_key and storage.enabled():
        try:
            storage.delete(instance.file_key)
        except Exception:
            logging.getLogger(__name__).exception("R2 delete failed")


def activate_order(order_id):
    """To'langan buyurtmani bir marta yoqadi."""
    with transaction.atomic():
        o = Order.objects.select_for_update().get(id=order_id)
        if o.approved:
            return
        now = timezone.now()
        from .plans import grant
        grant(o)
        o.approved = now
        o.save(update_fields=["approved"])


class Bot(models.Model):
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="bots")
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="bot")
    hello = models.CharField(max_length=500)
    rules = models.TextField(blank=True, max_length=4000)  # har qatorda: savol=javob

    fallback = models.CharField(max_length=500, blank=True)
    about = models.TextField(blank=True, max_length=4000)
    buttons = models.TextField(blank=True, max_length=500)
    ai = models.BooleanField(default=False)
    active = models.BooleanField(default=True)
    token_hash = models.CharField(max_length=64, blank=True, db_index=True)
    last_cast = models.DateTimeField(null=True, blank=True)
    paused = models.ManyToManyField("Room", blank=True, related_name="+")

    def match(self, text):
        for line in self.rules.splitlines():
            q, sep, ans = line.partition("=")
            if sep and q.strip() and q.strip().lower() in text.lower():
                return ans.strip()[:2000]
        return ""


class PushAd(models.Model):
    PRICE = 5  # AQSH dollari, bitta tarqatish
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    text = models.CharField(max_length=160)
    link = models.URLField(blank=True)
    created = models.DateTimeField(auto_now_add=True)
    sent = models.DateTimeField(null=True, blank=True)


class LiveReport(models.Model):
    live = models.ForeignKey(Live, on_delete=models.CASCADE, related_name="reports")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    created = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ("live", "user")


class Strike(models.Model):
    """Tasdiqlangan qoidabuzarlik (spam ro'yxati). O'chirilsa, jazo ham olinadi."""
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="strikes")
    live = models.OneToOneField(Live, null=True, blank=True, on_delete=models.SET_NULL)
    created = models.DateTimeField(auto_now_add=True)


class Privacy(models.Model):
    WHO = [("all", "Hamma"), ("friends", "Faqat do‘stlarim"), ("none", "Hech kim")]
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="privacy")
    private = models.BooleanField(default=False)
    msg = models.CharField(max_length=8, default="all", choices=WHO)
    comments = models.CharField(max_length=8, default="all", choices=WHO)
    hide_likes = models.BooleanField(default=False)
    words = models.TextField(blank=True, max_length=1000)


class Relation(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="relations")
    other = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+")
    kind = models.CharField(max_length=6)  # block | mute

    class Meta:
        unique_together = ("user", "other", "kind")


class Saved(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="saved")
    video = models.ForeignKey(Video, on_delete=models.CASCADE)
    created = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ("user", "video")


class Follow(models.Model):
    """Videolarga obuna (chat do'stligidan alohida)."""
    follower = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="following")
    target = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="followers")
    approved = models.BooleanField(default=True)

    class Meta:
        unique_together = ("follower", "target")


class AdminLog(models.Model):
    """Oxirgi amallar: faqat ega va adminlar ko'radi."""
    room = models.ForeignKey(Room, on_delete=models.CASCADE, related_name="log")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    text = models.CharField(max_length=120)
    created = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created"]


class StoryLike(models.Model):
    story = models.ForeignKey(Story, on_delete=models.CASCADE, related_name="likes")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)

    class Meta:
        unique_together = ("story", "user")


class StoryComment(models.Model):
    story = models.ForeignKey(Story, on_delete=models.CASCADE, related_name="comments")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    text = models.CharField(max_length=300)
    created = models.DateTimeField(auto_now_add=True)


class Davra(models.Model):
    """Ko'p kishilik video suhbat: egasi + 19 tagacha taklif qilingan."""
    MAX = 20
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="davras")
    title = models.CharField(max_length=80)
    public = models.BooleanField(default=False)  # False: faqat do'stlar
    comments_on = models.BooleanField(default=True)
    likes = models.PositiveIntegerField(default=0)
    guests = models.ManyToManyField(settings.AUTH_USER_MODEL, related_name="davra_invites", blank=True)
    ended = models.BooleanField(default=False)
    created = models.DateTimeField(auto_now_add=True)


class AiPlus(models.Model):
    PRICE = 20  # AQSH dollari / oy
    FREE = 20   # bepul foydalanuvchi uchun kunlik savol
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="ai")
    until = models.DateTimeField(null=True, blank=True)
    day = models.DateField(null=True, blank=True)
    used = models.PositiveIntegerField(default=0)
    daily = models.PositiveIntegerField(default=30)
    requested = models.BooleanField(default=False)


class Reaction(models.Model):
    EMOJI = ["👍", "❤️", "😁", "🎉", "🤝", "👌", "🔥"]
    message = models.ForeignKey(Message, on_delete=models.CASCADE, related_name="reactions")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    emoji = models.CharField(max_length=8)

    class Meta:
        unique_together = ("message", "user")
