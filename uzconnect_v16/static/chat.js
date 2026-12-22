(function () {
  const $ = (id) => document.getElementById(id);
  const box = $("msgs"), rooms = $("rooms");
  const wsUrl = (p) => (location.protocol === "https:" ? "wss://" : "ws://") + location.host + p;
  const dmTo = async (u) => {
    const r = await fetch("/dm/" + encodeURIComponent(u) + "/", { method: "POST", headers: { "X-CSRFToken": CSRF } });
    location.href = (await r.json()).url;
  };
  const pdm = $("pdm"); if (pdm) pdm.onclick = () => dmTo(pdm.dataset.u);
  if (box) {
    box.scrollTop = box.scrollHeight;
    box.querySelectorAll("img").forEach((i) => (i.onload = () => (box.scrollTop = box.scrollHeight)));
  }

  // ---- Login bo'yicha odam topish
  let timer;
  const q = $("q");
  if (q) q.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const res = $("res"); res.innerHTML = "";
      const v = q.value.trim().replace(/^@/, "");
      if (!v) return;
      const list = (await (await fetch("/users/?q=" + encodeURIComponent(v))).json()).users;
      if (!list.length) { const n = document.createElement("div"); n.className = "nores"; n.textContent = T.no_user; res.appendChild(n); return; }
      list.forEach((u) => {
        const d = document.createElement("button");
        d.type = "button"; d.className = "found";
        d.innerHTML = '<span class="av"><img alt=""></span><span class="fn"></span><span class="go"></span>';
        d.querySelector("img").src = UC.avatar(u.id);
        d.querySelector(".fn").textContent = "@" + u.name;
        d.querySelector(".go").textContent = T.write;
        d.onclick = () => dmTo(u.name);
        res.appendChild(d);
      });
    }, 250);
  });

  // ---- Chap ro'yxat: boshqa chatlardagi yangi xabarlar
  function touch(room, user, text, badge) {
    if (!rooms) return;
    const a = rooms.querySelector('a[data-room="' + room + '"]');
    if (!a) { const t = $("t"); if (!t || !t.value) location.reload(); return; }
    a.querySelector("small").textContent = user + ": " + text;
    if (badge) {
      let b = a.querySelector(".badge");
      if (!b) { b = document.createElement("span"); b.className = "badge"; b.textContent = "0"; a.appendChild(b); }
      b.textContent = (parseInt(b.textContent) || 0) + 1;
    }
    rooms.prepend(a);
  }
  window.UC && UC.on((n) => { if (n.room && n.room !== window.ROOM) touch(n.room, n.user, n.text, true); });

  if (!window.ROOM || !box) return;
  const me = box.dataset.me, isGroup = box.dataset.group === "1";

  function add(m) {
    const mine = m.user === me, d = document.createElement("div");
    d.className = "m" + (mine ? " me" : "");
    if (isGroup && !mine) { const s = document.createElement("small"); s.textContent = m.user; d.appendChild(s); }
    if (m.image && m.kind && m.kind !== "image") {
      const el = document.createElement(m.kind === "file" ? "a" : m.kind);
      if (m.kind === "file") { el.className = "file"; el.href = m.image; el.textContent = "📎 " + m.name; }
      else { el.src = m.image; el.controls = true; el.playsInline = true; }
      d.appendChild(el);
    } else if (m.image) {
      const i = document.createElement("img");
      i.src = m.image; i.alt = ""; i.onclick = () => window.open(m.image);
      i.onload = () => (box.scrollTop = box.scrollHeight);
      d.appendChild(i);
    }
    if (m.text) { const sp = document.createElement("span"); sp.textContent = m.text; d.appendChild(sp); }
    const t = document.createElement("time"); t.textContent = m.time; d.appendChild(t); d.dataset.id = m.id;
    if (mine) { const x = document.createElement("button"); x.type = "button"; x.className = "mdel"; x.textContent = "🗑"; d.appendChild(x); }
    box.appendChild(d); box.scrollTop = box.scrollHeight;
  }

  let typingTimer;
  function showTyping(u) {
    const el = $("typing"); el.textContent = u ? T.typing : "";
    clearTimeout(typingTimer);
    if (u) typingTimer = setTimeout(() => (el.textContent = ""), 3000);
  }

  let ws, queue = [];
  (function connect() {
    ws = new WebSocket(wsUrl("/ws/chat/" + window.ROOM + "/"));
    ws.onopen = () => { queue.forEach((m) => ws.send(m)); queue = []; };
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.deleted) { const el = box.querySelector('.m[data-id="' + m.deleted + '"]'); if (el) el.remove(); return; }
      if (m.typing) return showTyping(m.typing);
      showTyping(null); add(m);
      touch(window.ROOM, m.user, m.text || T.photo, false);
    };
    ws.onclose = () => setTimeout(connect, 1500);
  })();

  box.addEventListener("click", async (e) => {
    const x = e.target.closest(".mdel"); if (!x || !confirm("Hammadan o‘chirilsinmi?")) return;
    const d = x.closest(".m"), r = await fetch("/msg/" + d.dataset.id + "/delete/", { method: "POST", headers: { "X-CSRFToken": CSRF } });
    if (r.ok) d.remove(); else alert("O‘chirilmadi");
  });

  let lastTyping = 0;
  $("t").addEventListener("input", () => {
    const n = Date.now();
    if (n - lastTyping > 2000 && ws.readyState === 1) { lastTyping = n; ws.send('{"typing":true}'); }
  });
  $("f").addEventListener("submit", (e) => {
    e.preventDefault();
    const t = $("t").value.trim(); if (!t) return;
    const m = JSON.stringify({ text: t });
    ws.readyState === 1 ? ws.send(m) : queue.push(m);
    $("t").value = "";
  });

  // ---- Fayl, rasm, video va ovozli xabar
  async function sendFile(blob, name) {
    const fd = new FormData();
    fd.append("image", blob, name); fd.append("text", $("t").value.trim()); $("t").value = "";
    const r = await fetch("/r/" + window.ROOM + "/upload/", { method: "POST", headers: { "X-CSRFToken": CSRF }, body: fd }).catch(() => null);
    if (!r || !r.ok) alert("Fayl yuborilmadi (20 MB gacha)");
  }
  const file = $("file");
  file.addEventListener("change", () => { const f = file.files[0]; if (f) sendFile(f, f.name); file.value = ""; });
  let recorder;
  $("rec").onclick = async () => {
    if (recorder) return recorder.stop();
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true }), parts = [];
      recorder = new MediaRecorder(s);
      recorder.ondataavailable = (e) => parts.push(e.data);
      recorder.onstop = () => {
        const type = recorder.mimeType.split(";")[0];
        s.getTracks().forEach((t) => t.stop()); recorder = null; $("rec").classList.remove("on");
        sendFile(new Blob(parts, { type }), "ovoz." + type.split("/")[1]);
      };
      recorder.start(); $("rec").classList.add("on");
    } catch (e) { alert("Mikrofonga ruxsat bering"); }
  };
})();
