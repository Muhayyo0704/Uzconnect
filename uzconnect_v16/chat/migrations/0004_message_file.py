from django.db import migrations, models
class Migration(migrations.Migration):
    dependencies = [("chat", "0003_profile_phone_room_admins_room_owner_video_views_and_more")]
    operations = [migrations.AddField("message", n, models.CharField(max_length=l, blank=True)) for n, l in (("kind", 5), ("filename", 120))]
