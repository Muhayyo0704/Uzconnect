/* Umumiy: bildirishnoma ulanishi + "ilova" sifatida o'rnatish (PWA) */
(function () {
  const UC = (window.UC = {
    handlers: [], queue: [], ws: null,
    url: (p) => (location.protocol === "https:" ? "wss://" : "ws://") + location.host + p,
    on(f) { this.handlers.push(f); },
    send(o) {
      const m = JSON.stringify(o);
      if (this.ws && this.ws.readyState === 1) this.ws.send(m); else this.queue.push(m);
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
})();
