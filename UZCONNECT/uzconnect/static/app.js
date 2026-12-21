(function () {
  const UC = (window.UC = {
    handlers: [], queue: [], ws: null, reconnectDelay: 1500,
    url: (p) => (location.protocol === "https:" ? "wss://" : "ws://") + location.host + p,
    on(f) { this.handlers.push(f); },
    send(o) {
      const m = JSON.stringify(o);
      if (this.ws && this.ws.readyState === 1) this.ws.send(m);
      else if (this.queue.length < 200) this.queue.push(m);
    },
    avatar: (id) => "/avatar/" + encodeURIComponent(id) + "/",
  });
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  if (document.body.classList.contains("livepage")) return;

  function connect() {
    try { UC.ws = new WebSocket(UC.url("/ws/notify/")); } catch (e) { setTimeout(connect, UC.reconnectDelay); return; }
    UC.ws.onopen = () => { UC.reconnectDelay = 1500; UC.queue.forEach((m) => UC.ws.send(m)); UC.queue = []; };
    UC.ws.onmessage = (e) => {
      try { const d = JSON.parse(e.data); UC.handlers.forEach((h) => h(d)); } catch (_) {}
    };
    UC.ws.onclose = () => { UC.reconnectDelay = Math.min(UC.reconnectDelay * 1.5, 15000); setTimeout(connect, UC.reconnectDelay); };
  }
  connect();
  setInterval(() => { if (UC.ws && UC.ws.readyState === 1) UC.ws.send('{"ping":1}'); }, 40000);
})();
