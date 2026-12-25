# UzConnect: chat, hikoyalar, videolar, jonli efir va qo'ng'iroqlar

Django + WebSocket (Channels) asosidagi sayt. Telefon, planshet va kompyuterda bir xil ochiladi, telefonga ilova sifatida o'rnatiladi.

## Imkoniyatlar
- **Login va parol** bilan kirish; do'stni **loginini yozib topish**; shaxsiy va guruh chatlari, rasm yuborish, "yozmoqda", o'qilmagan xabarlar
- **Profil rasmi** va "haqida" matni; profil sahifasi (`/u/login/`) videolar bilan
- **Hikoyalar** (24 soat): rasm yoki 30 soniyagacha video
- **Videolar** (Reels kabi lenta): joylash (40 MB, 90 soniyagacha), yurak, izohlar
- **Jonli efir**: ko'plab tomoshabin, yurak (har kishi 100 tagacha), izohlar; efir egasi izohni bosib javob yozadi; efir **1 soat**dan keyin o'zi tugaydi
- **Ovozli va video qo'ng'iroq** (shaxsiy chatda)
- **Sozlamalar**: til (o'zbekcha, ruscha, inglizcha), mavzu (avto/yorug'/qorong'i), jonli efirni kim ko'radi (hamma/do'stlar), onlayn holatni kim ko'radi (hamma/do'stlar/hech kim), qo'ng'iroqlarga ruxsat, parolni o'zgartirish
- "Do'stlar": siz bilan shaxsiy yoki guruh chatida bo'lgan odamlar (umumiy chatdan tashqari)

## Render'ga joylash (eng muhim qadamlar)
1. Zip ichidagi **barcha fayllarni** (`manage.py`, `render.yaml`, `chat/`, `templates/`... ) GitHub repository'ning **ildiziga** yuklang. `manage.py` papka ichida emas, repository ildizida turishi shart.
2. Render → **New → Blueprint** → repository'ni tanlang. `render.yaml` sayt va PostgreSQL bazani o'zi sozlaydi.
3. Deploy tugagach (**Live** holati), Render bergan `https://....onrender.com` manzilini oching.

Qo'lda "Web Service" yaratsangiz:
- Build Command: `pip install -r requirements.txt && python manage.py collectstatic --noinput`
- Start Command: `python manage.py migrate --noinput && daphne -b 0.0.0.0 -p $PORT --proxy-headers uzconnect.asgi:application`
- Health Check Path: `/healthz`
- Environment: `PYTHON_VERSION=3.12.3`, `DEBUG=0`, `SECRET_KEY=(uzun tasodifiy matn)`, `DATABASE_URL=(Render PostgreSQL manzili)`

Admin yaratish: Render → Shell → `python manage.py createsuperuser` → `/admin/`

## 522 xatosi chiqsa
522 = "server javob bermadi" (Cloudflare serverga ulana olmadi). Kod emas, joylashtirish yoki domen sozlamasi sababchi bo'ladi:
1. **Avval `.onrender.com` manzilini to'g'ridan-to'g'ri oching.** Ochilsa, sayt ishlayapti, muammo domen/Cloudflare'da: DNS'da domen Render bergan manzilga CNAME bo'lsin, Cloudflare'da proksi (to'q sariq bulut) o'chirilsin ("DNS only") yoki SSL/TLS rejimi "Full" bo'lsin, Render'da Settings → Custom Domains'ga domen qo'shilgan bo'lsin.
2. `.onrender.com` ham ochilmasa: Render → Logs'ni oching. Build yoki Start xatosi shu yerda yoziladi. Ko'p uchraydigan sabab: fayllar repository ildizida emas (1-qadam).
3. Bepul rejada sayt 15 daqiqa ishlatilmasa uxlaydi, birinchi ochilishi 30-60 soniya olishi mumkin. Biroz kuting.

## Ko'plab tomoshabin uchun jonli efir (LiveKit)
Sozlamasangiz efir oddiy rejimda ishlaydi va 8 tomoshabingacha yetadi. Yuzlab tomoshabin uchun:
1. https://livekit.io da bepul hisob oching (LiveKit Cloud), loyiha yarating.
2. Render → Environment'ga qo'shing: `LIVEKIT_URL` (masalan `wss://nomi.livekit.cloud`), `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`.
3. Qayta deploy qiling. Boshqa hech narsa o'zgarmaydi.

## Boshqa o'zgaruvchilar
| Nomi | Vazifasi |
|---|---|
| `TURN_URL`, `TURN_USER`, `TURN_PASS` | Ba'zi mobil tarmoqlarda qo'ng'iroq ulanishi uchun TURN server |
| `LIVE_MAX_VIEWERS` | Oddiy rejimda efir tomoshabinlari soni (8) |
| `CUSTOM_DOMAIN` | O'z domeningiz (ixtiyoriy) |
| `REDIS_URL` | Bir nechta server nusxasi ishlaganda |
| `SECURE_COOKIES=0` | Faqat HTTPS'siz serverda sinash uchun |

## Kompyuterda sinash
    pip install -r requirements.txt
    python manage.py migrate
    python manage.py runserver
Ikki xil brauzerda ikkita hisob yarating va yozishib ko'ring.

## Eslatmalar
- Rasm, hikoya va videolar PostgreSQL bazada saqlanadi. Render'ning bepul bazasi kichik va vaqtinchalik, ko'p video uchun pullik reja yoki tashqi saqlash (masalan Cloudflare R2, S3) kerak bo'ladi.
- Kamera, mikrofon va qo'ng'iroqlar faqat HTTPS orqali ishlaydi (Render buni o'zi beradi).

## Tuzilishi
- `chat/models.py`, `chat/views.py`, `chat/consumers.py`: ma'lumotlar, sahifalar, real vaqt (chat, efir, qo'ng'iroq)
- `chat/i18n.py`: uch tildagi matnlar
- `templates/`, `static/` (`style.css`, `app.js`, `chat.js`, `call.js`, `stories.js`, `videos.js`, `live.js`, `settings.js`)
