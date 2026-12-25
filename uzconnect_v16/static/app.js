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

  (function connect() {
    UC.ws = new WebSocket(UC.url("/ws/notify/"));
    UC.ws.onopen = () => { UC.queue.forEach((m) => UC.ws.send(m)); UC.queue = []; };
    UC.ws.onmessage = (e) => { let d; try { d = JSON.parse(e.data); } catch (x) { return; } UC.handlers.forEach((h) => h(d)); };
    UC.ws.onclose = () => setTimeout(connect, 2000);
  })();
  // telefon ekrani qayta yonganda ulanish darhol tiklanadi
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && UC.ws && UC.ws.readyState === 1) UC.ws.send('{"ping":1}');
  });
  // "men onlaynman" signali
  setInterval(() => { if (UC.ws && UC.ws.readyState === 1) UC.ws.send('{"ping":1}'); }, 40000);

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
