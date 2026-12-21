# UzConnect v8 — GitHub va Render Deploy

- Root Directory: `uzconnect`
- Build Command: `pip install -r requirements.txt && python manage.py makemigrations --noinput && python manage.py migrate --noinput && python manage.py collectstatic --noinput`
- Start Command: `daphne -b 0.0.0.0 -p $PORT uzconnect.asgi:application`
