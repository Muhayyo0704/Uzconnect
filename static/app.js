/* Umumiy: bildirishnoma ulanishi, onlayn holat, PWA */
(function () {
  const UC = (window.UC = {
    handlers: [], queue: [], ws: null,
    url: (p) => (location.protocol === "https:" ? "wss://" : "ws://") + location.host + p,
    on(f) { this.handlers.push(f); },
    send(o) {
      const m = JSON.stringify(o);
      if (this.ws && this.ws.readyState === 1) this.ws.send(m); else this.queue.push(m);
    },
    avatar: (id) => "/avatar/" + id + "/",
    fmtSeen(ts) {
      const d = new Date(ts * 1000), now = new Date(), hm = d.toTimeString().slice(0, 5);
      const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
      const diff = Math.round((day(now) - day(d)) / 86400000);
      if (diff === 0) return T.today + " " + hm;
      if (diff === 1) return T.yesterday + " " + hm;
      return String(d.getDate()).padStart(2, "0") + "." + String(d.getMonth() + 1).padStart(2, "0") + " " + hm;
    },
  });
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  if (document.body.classList.contains("livepage")) return;

  // Bildirishnoma ulanishi: uzilsa darhol tiklanadi, "o'lik" ulanish aniqlanadi (qo'ng'iroq yetib borishi uchun)
  let pongT = null, retryT = null, delay = 500;
  function connect() {
    clearTimeout(retryT);
    if (UC.ws && UC.ws.readyState < 2) return;
    const ws = (UC.ws = new WebSocket(UC.url("/ws/notify/")));
    ws.onopen = () => { delay = 500; const q = UC.queue; UC.queue = []; q.forEach((m) => ws.send(m)); };
    ws.onmessage = (e) => {
      let d; try { d = JSON.parse(e.data); } catch (x) { return; }
      if (d.pong) { clearTimeout(pongT); pongT = null; return; }
      UC.handlers.forEach((h) => { try { h(d); } catch (x) { console.error(x); } });
    };
    ws.onclose = () => {
      if (UC.ws !== ws) return;
      clearTimeout(pongT); pongT = null;
      retryT = setTimeout(connect, delay); delay = Math.min(delay * 2, 4000);
    };
  }
  function ping() {
    const ws = UC.ws;
    if (!ws || ws.readyState > 1) return connect();
    if (ws.readyState !== 1) return;
    ws.send('{"ping":1}');
    if (!pongT) pongT = setTimeout(() => {       // javob kelmadi: ulanish o'lgan, yangisini ochamiz
      pongT = null;
      if (UC.ws === ws) { ws.onclose = null; try { ws.close(); } catch (e) {} UC.ws = null; connect(); }
    }, 6000);
  }
  document.addEventListener("DOMContentLoaded", connect);
  // telefon ekrani qayta yonganda yoki internet qaytganda ulanish darhol tiklanadi
  document.addEventListener("visibilitychange", () => { if (!document.hidden) ping(); });
  window.addEventListener("online", ping);
  window.addEventListener("pageshow", ping);
  window.addEventListener("focus", ping);
  // "men onlaynman" signali
  setInterval(ping, 25000);

  // Boshqalarning onlayn holati (maxfiylik sozlamalari serverda hisobga olinadi)
  async function presence() {
    const els = [...document.querySelectorAll("[data-peer]")];
    const ids = [...new Set(els.map((e) => e.dataset.peer))];
    if (!ids.length) return;
    try {
      const p = (await (await fetch("/presence/?ids=" + ids.join(","))).json()).p;
      els.forEach((el) => { const dot = el.querySelector(".dot"); if (dot) dot.classList.toggle("on", !!(p[el.dataset.peer] && p[el.dataset.peer].online)); });
      const pres = document.getElementById("pres"), main = document.querySelector("#main [data-peer], .hero [data-peer]");
      if (pres && main) {
        const d = p[main.dataset.peer];
        pres.textContent = d ? (d.online ? T.online : d.seen ? T.last_seen.replace("{t}", UC.fmtSeen(d.seen)) : "") : "";
        pres.classList.toggle("on", !!(d && d.online));
      }
    } catch (e) {}
  }
  presence(); setInterval(presence, 30000);
})();

// Tiniq video: yuqori bitreyt va o'lchamni saqlash
window.sharp = (pc) => pc.getSenders().forEach((s) => {
  if (!s.track) return;
  const p = s.getParameters(); if (!p.encodings || !p.encodings.length) return;
  if (s.track.kind === "audio") p.encodings[0].priority = p.encodings[0].networkPriority = "high";
  else { p.encodings[0].maxBitrate = 3500000; p.degradationPreference = "balanced"; }
  s.setParameters(p).catch(() => {});
});
// ↔ tugmasi: o'z tasviringizni ko'zguli / ko'zgusiz qilish
(function () {
  const root = document.documentElement;
  try { root.classList.toggle("nomirror", localStorage.getItem("nomirror") === "1"); } catch (e) {}
  const host = document.getElementById("live");
  const put = (el) => { const b = document.createElement("button"); b.type = "button"; b.className = "cbtn"; b.textContent = "↔"; b.title = "Ko‘zgu";
    b.onclick = () => { const on = root.classList.toggle("nomirror"); try { localStorage.setItem("nomirror", on ? "1" : "0"); } catch (e) {} }; el.prepend(b); };
  document.addEventListener("DOMContentLoaded", () => {
    const el = host && host.classList.contains("hostmode") ? host.querySelector(".lctl") : document.getElementById("cact");
    if (el) put(el);
  });
})();

// Vaqt nazorati
setInterval(() => { try { const m = +localStorage.getItem("tlim"); if (!m) return;
  const t0 = +sessionStorage.getItem("t0") || Date.now(); sessionStorage.setItem("t0", t0);
  if (Date.now() - t0 > m * 60000) { sessionStorage.setItem("t0", Date.now()); alert("Siz UzConnect’da " + m + " daqiqa bo‘ldingiz. Biroz dam oling."); } } catch (e) {} }, 30000);

// APK ogohlantirishi: fayl o'chirilmaguncha signal
(function () {
  let bar, ctx, items = [];
  const beep = () => { if (!items.length || !ctx || ctx.state !== "running") return; const o = ctx.createOscillator(), g = ctx.createGain(); o.type = "square"; g.gain.value = 0.15; o.connect(g).connect(ctx.destination); o.frequency.setValueAtTime(880, ctx.currentTime); o.frequency.setValueAtTime(620, ctx.currentTime + 0.3); o.start(); o.stop(ctx.currentTime + 0.6); };
  document.addEventListener("click", () => { try { ctx = ctx || new AudioContext(); ctx.resume(); } catch (e) {} });
  async function check() {
    try { items = (await (await fetch("/apk/")).json()).items; } catch (e) { return; }
    if (bar) bar.remove(); bar = null; if (!items.length) return;
    const m = items[0]; bar = document.createElement("div"); bar.className = "apkbar";
    bar.append("🚨 Xavfli bo‘lishi mumkin: @" + m.from + " APK yubordi (" + m.name + "). O‘rnatmang!");
    const del = document.createElement("button"); del.type = "button"; del.textContent = "Faylni o‘chirish";
    del.onclick = async () => { const c = document.cookie.match(/csrftoken=([^;]+)/); await fetch("/msg/" + m.id + "/delete/", { method: "POST", headers: { "X-CSRFToken": c ? c[1] : window.CSRF }, body: new URLSearchParams({ all: "0" }) }); location.reload(); };
    bar.append(del); document.body.append(bar);
  }
  check(); setInterval(check, 10000); setInterval(beep, 1500);
})();
