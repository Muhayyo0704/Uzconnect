# UzConnect — haqiqiy chat sayt (Django + WebSocket)

Ro'yxatdan o'tish, shaxsiy chat, guruhlar, real vaqtda xabarlar. Dizayn WhatsApp uslubida.

## Kompyuterda ishga tushirish
    pip install -r requirements.txt
    python manage.py migrate
    python manage.py runserver
Brauzerda http://127.0.0.1:8000 ni oching. Ikkinchi brauzer (yoki inkognito) oynada boshqa hisob yarating va yozishib ko'ring.

## Render'ga joylash (telefondan ham bo'ladi)
1. Papkadagi hamma fayllarni GitHub repository'ga yuklang (`manage.py` repository ildizida turishi kerak).
2. Render → New → Blueprint → repository'ni tanlang. `render.yaml` hammasini o'zi sozlaydi (sayt + PostgreSQL baza).
3. Tayyor bo'lgach, Render bergan manzil ochiladi. O'z domeningiz bo'lsa: Render'da Custom Domain qo'shing va Environment'ga `CUSTOM_DOMAIN=sizning-domen.uz` kiriting.
4. Admin panel uchun Render Shell'da: `python manage.py createsuperuser` → /admin/

Eslatma: bepul rejada sayt uzoq vaqt ishlatilmasa "uxlab qoladi", birinchi ochilish sekin bo'ladi.
Ko'p foydalanuvchi bo'lsa Render'da Redis qo'shib, `REDIS_URL` o'zgaruvchisini kiriting.

## Imkoniyatlar
- **Login va parol** bilan ro'yxatdan o'tish/kirish. Do'stni **loginini yozib topish** (chap tepada qidiruv) va shaxsiy chat ochish
- Shaxsiy va guruh chatlari, 📎 rasm yuborish, "yozmoqda", o'qilmagan xabarlar soni
- **Hikoyalar**: rasm yoki video (30 soniyagacha), izoh bilan, 24 soatdan keyin yo'qoladi. Kim ko'rganini ko'rish, o'chirish.
  Hikoyani faqat siz bilan shaxsiy yoki guruh chatida bo'lgan odamlar ko'radi
- **Jonli efir**: kamerani yoqib efir boshlash, tomoshabinlar ko'radi va izoh yozadi. Bir vaqtda 8 tomoshabingacha (`LIVE_MAX_VIEWERS` bilan o'zgaradi)
- **Ovozli va video qo'ng'iroq**: shaxsiy chatda tepadagi 📞 / 🎥 tugmalari
- **Telefonga ilova sifatida o'rnatiladi** (Android: "Install app", iPhone: Safari → Ulashish → "Bosh ekranga qo'shish")
- Telefon, planshet va noutbukda bir xil ochiladi va qurilmaga moslashadi; yorug'/qorong'i rejim avtomatik

## Muhim eslatmalar
- Kamera, mikrofon va qo'ng'iroqlar faqat **HTTPS** orqali ishlaydi. Render buni o'zi beradi. Kompyuterda `localhost` ham ishlaydi
- Qo'ng'iroq va efir WebRTC bilan to'g'ridan-to'g'ri ulanadi. Ba'zi mobil operator tarmoqlarida (qattiq NAT) aloqa o'rnatilmasligi mumkin. Bunda **TURN server** kerak: Render'da `TURN_URL`, `TURN_USER`, `TURN_PASS` o'zgaruvchilarini kiriting
- Efir tomoshabinlarining hammasi boshlovchining internetidan yuklanadi, shuning uchun soni cheklangan. Yuzlab tomoshabin uchun maxsus media server (masalan LiveKit) kerak bo'ladi
- Hikoya va rasmlar PostgreSQL bazada saqlanadi. Bepul Render bazasi hajmi kichik va vaqtinchalik, jiddiy ishlatishda pullik rejaga o'ting

## Tuzilishi
- chat/models.py — Room (shaxsiy yoki guruh), Message
- chat/consumers.py — WebSocket: xabarni saqlaydi va hammaga yuboradi
- chat/views.py — bosh sahifa, qidiruv, shaxsiy chat, guruh, ro'yxatdan o'tish
- chat/views.py ichida hikoyalar, efir va PWA; chat/consumers.py ichida chat, qo'ng'iroq va efir signallari
- templates/, static/ — dizayn (style.css), chat.js, call.js, stories.js, live.js, app.js
