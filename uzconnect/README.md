# UzConnect v2.0 (Haqiqiy Real-Time Platforma)

UzConnect — Telegram uslubidagi ID raqamlari, guruhlar, kanallar, admin rollari, Stories (ko'rganlar ro'yxati va ovozi bilan), aylana video-xabarlar (20 soniyagacha), ovozli xabarlar, rasm/video/lokatsiya/GIF/emoji, xabarlarni o'chirish, WebRTC video qo'ng'iroq (oyna/kamera tuzatilgan) va jonli efir (ovozli + effektlar/filtrlar bilan) funksiyalariga ega to'liq loyiha.

## Ishga tushirish

1. Paketlarni o'rnating:
   ```bash
   npm install
   ```
2. Serverni ishga tushiring:
   ```bash
   npm start
   ```
3. Brauzerda oching:
   `http://localhost:3000`

## Xususiyatlar
- **Telegram kabi ID raqamlari**: Har bir foydalanuvchiga avtomatik unikal ID (`UZ-100001` va h.k.) va `@username` beriladi.
- **Chatlar, Guruhlar va Kanallar**: Guruh va kanal yaratish, admin tayinlash, a'zo qo'shish, xabarlarni o'chirish (faqat o'zi uchun yoki hamma uchun).
- **Media va Xabar turlari**: Rasm, video, ovozli xabar (MediaRecorder), 20 soniyalik aylana video-xabar (Canvas/MediaRecorder), lokatsiya (GPS), GIF va emoji.
- **Stories**: Ko'rinish sozlamasi (`public` — butun dunyo, `friends` — do'stlar), ovozli ijro, ko'rganlar ro'yxati (`viewers`).
- **WebRTC Video Qo'ng'iroq & Jonli Efir**: Xiralikni kamaytirish, oynaviy aks (mirror) to'g'rilash, mikrofon/audio oqimi (ovoz chiqishi kafolatlangan), UzConnect ichki effektlari (Tiniq/HD, Yuzni bezash/Beauty, Snap-style quvnoq effektlar, Neon).
- **Dizayn**: Instagramga o'xshamaydigan, yashil, ko'k, qizil va oq ranglar uyg'unligidagi zamonaviy responsive interfeys (Android, iOS, planshet, noutbuk).
