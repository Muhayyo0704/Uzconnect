# UzConnect Bot API
Token: Botlarim → botingiz → API. Sarlavha: `Authorization: Bearer TOKEN`

- `GET /api/bot/updates/?after=<oxirgi_id>`: yangi xabarlar
- `POST /api/bot/send/` JSON `{"chat_id": 5, "text": "Salom"}`

```python
import time, requests
URL = "https://uzconnect.uz/api/bot"
H = {"Authorization": "Bearer TOKEN"}
last = 0
while True:
    for m in requests.get(f"{URL}/updates/?after={last}", headers=H, timeout=30).json()["result"]:
        last = m["id"]
        requests.post(f"{URL}/send/", headers=H, json={"chat_id": m["chat_id"], "text": "Siz yozdingiz: " + m["text"]}, timeout=30)
    time.sleep(3)
```
Bu misol qayta ishga tushsa, eski xabarlarga yana javob beradi: `last` qiymatini faylda saqlang.
