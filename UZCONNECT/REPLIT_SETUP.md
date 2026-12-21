# UzConnect — Replit va Barcha Platformalarda Ishga Tushirish

1. Replit **Secrets** bo‘limiga quyidagilarni kiriting:
   - `SECRET_KEY` (majburiy, uzun tasodifiy satr)
   - `DATABASE_URL` (PostgreSQL bo‘lsa; bo‘lmasa SQLite ishlaydi)
   - `REDIS_URL` (Redis bo‘lsa; bo‘lmasa InMemoryChannelLayer ishlaydi)
   - `MEDIA_ROOT` (doimiy disk yoki mount yo‘li, bo‘lmasa `uzconnect/media`)
   - `TURN_URLS`, `TURN_USERNAME`, `TURN_CREDENTIAL` (mobil/qattiq NAT qo‘ng‘iroqlar uchun)
2. **Run** tugmasini bosing — `.replit` fayli migratsiya, `collectstatic` va `daphne` ASGI serverini ishga tushiradi.
3. Kontaktlar bo‘limida brauzer Contact Picker API ni qo‘llab-quvvatlamasa, foydalanuvchilar `@login` yoki `UZ-ID` orqali qo‘shiladi.
