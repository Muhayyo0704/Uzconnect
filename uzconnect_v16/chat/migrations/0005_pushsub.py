from django.conf import settings
from django.db import migrations, models
class Migration(migrations.Migration):
    dependencies = [("chat", "0004_message_file")]
    operations = [migrations.CreateModel("PushSub", [
        ("id", models.BigAutoField(primary_key=True, serialize=False, auto_created=True)),
        ("endpoint", models.TextField(unique=True)), ("data", models.JSONField()),
        ("user", models.ForeignKey(on_delete=models.CASCADE, to=settings.AUTH_USER_MODEL))])]
