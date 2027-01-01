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
      const data = await (await fetch("/users/?q=" + encodeURIComponent(v))).json(), list = data.users;
      res.innerHTML = "";
      (data.rooms || []).forEach((r) => { const a = document.createElement("a"); a.className = "found"; a.href = r.url; a.textContent = "👥 " + r.name; res.appendChild(a); });
      if (!list.length && !(data.rooms || []).length) { const n = document.createElement("div"); n.className = "nores"; n.textContent = T.no_user; res.appendChild(n); return; }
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
    if (m.id && box.querySelector('.m[data-id="' + m.id + '"]')) return;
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
    if (m.text) { const sp = document.createElement("span"); sp.textContent = m.text; linkify(sp); d.appendChild(sp); }
    const t = document.createElement("time"); t.textContent = m.time; d.appendChild(t); d.dataset.id = m.id;
    if (mine || box.dataset.admin === "1") { const x = document.createElement("button"); x.type = "button"; x.className = "mdel"; x.textContent = "🗑"; d.appendChild(x); }
    box.appendChild(d); box.scrollTop = box.scrollHeight;
  }

  function linkify(el) {
    const parts = el.textContent.split(/((?:https?:\/\/|www\.)[^\s<>"]+)/g);
    if (parts.length < 2) return;
    el.textContent = "";
    parts.forEach((p, i) => {
      if (!(i % 2)) return el.append(p);
      const a = document.createElement("a"); a.textContent = p; a.href = p.startsWith("www.") ? "https://" + p : p;
      a.rel = "noopener noreferrer"; if (a.host !== location.host) a.target = "_blank";
      a.style.textDecoration = "underline"; el.append(a);
    });
  }
  box.querySelectorAll(".m > span").forEach(linkify);
  if (!box.closest("body").querySelector('#rooms [aria-current][data-g="1"], #rooms [aria-current][data-g="2"]')) box.dataset.admin = "1"; // shaxsiy chat: ikkala tomon o'chiradi
  if (box.dataset.admin === "1") box.querySelectorAll(".m").forEach((d) => {
    if (d.querySelector(".mdel")) return;
    const x = document.createElement("button"); x.type = "button"; x.className = "mdel"; x.textContent = "🗑"; d.appendChild(x);
  });
  const camBtn = document.createElement("button"); camBtn.type = "button"; camBtn.className = "ico"; camBtn.textContent = "📷";
  camBtn.title = "Kameradan rasm yoki video"; $("rec").before(camBtn);
  camBtn.onclick = async () => {
    let facing = "user", stream, rec, file;
    const d = document.createElement("dialog"); d.className = "cap";
    d.innerHTML = '<video autoplay playsinline muted></video><div class="row">' + ["📸 Rasm", "⏺ Video", "🔄", "Yuborish", "✕"].map((t) => '<button type="button" class="btn">' + t + "</button>").join("") + "</div>";
    const v = d.querySelector("video"), [photo, video, turn, ok, close] = d.querySelectorAll("button");
    const stop = () => stream && stream.getTracks().forEach((t) => t.stop());
    const open = async () => {
      stop();
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1280 } }, audio: true });
      if (!d.isConnected) return stop();
      v.srcObject = stream;
    };
    const review = (blob, name) => {
      file = [blob, name]; stop(); ok.hidden = false; photo.hidden = video.hidden = turn.hidden = true;
      const url = URL.createObjectURL(blob);
      if (blob.type.startsWith("image")) { const img = document.createElement("img"); img.src = url; v.replaceWith(img); }
      else { v.srcObject = null; v.src = url; v.muted = false; v.controls = true; }
    };
    ok.hidden = true;
    d.addEventListener("close", () => { if (rec && rec.state === "recording") rec.stop(); stop(); d.remove(); });
    close.onclick = () => d.close();
    turn.onclick = () => { facing = facing === "user" ? "environment" : "user"; open().catch(() => alert("Kamera almashmadi")); };
    photo.onclick = () => {
      if (!v.videoWidth) return;
      const c = document.createElement("canvas"); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext("2d").drawImage(v, 0, 0);
      c.toBlob((b) => review(b, "rasm.jpg"), "image/jpeg", 0.9);
    };
    video.onclick = () => {
      if (!stream) return;
      if (rec) return rec.stop();
      const parts = [], mp4 = "video/mp4;codecs=avc1,mp4a.40.2";
      rec = new MediaRecorder(stream, Object.assign({ videoBitsPerSecond: 2000000 }, MediaRecorder.isTypeSupported(mp4) ? { mimeType: mp4 } : {}));
      rec.ondataavailable = (e) => parts.push(e.data);
      rec.onstop = () => { if (!d.isConnected) return; const type = rec.mimeType.split(";")[0] || "video/webm"; review(new Blob(parts, { type }), "video." + type.split("/")[1]); };
      rec.start(); video.textContent = "⏹ Tugatish"; photo.hidden = turn.hidden = true;
      const mine = rec; setTimeout(() => mine.state === "recording" && mine.stop(), 60000);
    };
    ok.onclick = () => { sendFile(file[0], file[1]); d.close(); };
    document.body.appendChild(d); d.showModal();
    try { await open(); } catch (e) { d.close(); alert("Kamera va mikrofonga ruxsat bering"); }
  };
  let typingTimer;
  function showTyping(u) {
    const el = $("typing"); el.textContent = u ? T.typing : "";
    clearTimeout(typingTimer);
    if (u) typingTimer = setTimeout(() => (el.textContent = ""), 3000);
  }

  async function paint() {
    const r = await fetch("/r/" + window.ROOM + "/reactions/").catch(() => null); if (!r || !r.ok) return;
    const items = (await r.json()).items;
    box.querySelectorAll(".m[data-id]").forEach((m) => {
      const data = items[m.dataset.id], text = data ? Object.entries(data).map(([e, n]) => e + (n > 1 ? " " + n : "")).join("  ") : "";
      let el = m.querySelector(".rxs");
      if (!text) { if (el) el.remove(); return; }
      if (!el) { el = document.createElement("div"); el.className = "rxs"; m.appendChild(el); }
      if (el.textContent !== text) el.textContent = text;
    });
  }
  paint(); setInterval(() => !document.hidden && paint(), 4000);
  let ws;
  (function connect() {
    ws = new WebSocket(wsUrl("/ws/chat/" + window.ROOM + "/"));
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.deleted) { const el = box.querySelector('.m[data-id="' + m.deleted + '"]'); if (el) el.remove(); return; }
      if (m.typing) return showTyping(m.typing);
      showTyping(null); add(m);
      touch(window.ROOM, m.user, m.text || T.photo, false);
    };
    ws.onclose = () => setTimeout(connect, 1500);
  })();

  const api = async (u, o) => {
    const r = await fetch(u, { method: "POST", headers: { "X-CSRFToken": CSRF }, body: new URLSearchParams(o) }).catch(() => null);
    if (!r || !r.ok) alert("Bajarilmadi (ruxsat yoki internetni tekshiring)");
    return !!(r && r.ok);
  };
  function sheet(build) {
    const d = document.createElement("dialog"); d.className = "cap menu";
    const item = (label, fn) => { const b = document.createElement("button"); b.type = "button"; b.className = "btn ghost"; const P = { "↩": "M9 14 4 9l5-5M4 9h10a6 6 0 0 1 6 6v4", "📋": "M9 9h11v12H9zM5 15H4V3h11v2", "➡": "m15 14 5-5-5-5M20 9H10a6 6 0 0 0-6 6v4", "📌": "M9 3h6l-1 6 4 4H6l4-4zM12 13v8", "✏": "M4 20h4L19 9l-4-4L4 16z", "🔖": "M6 3h12v18l-6-4-6 4z", "🗑": "M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14" }, key = Object.keys(P).find((k) => label.startsWith(k));
      if (key) { b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' + P[key] + '"/></svg>'; b.append(label.slice(key.length).trim()); if (key === "🗑") b.classList.add("del"); } else b.textContent = label;
      b.onclick = () => { d.close(); fn && fn(d); }; d.appendChild(b); };
    d.addEventListener("close", () => d.remove()); build(item, d); item("Bekor qilish");
    document.body.appendChild(d); d.showModal();
  }
  function askDelete(m) {
    sheet((item, d) => {
      const l = document.createElement("label"), c = document.createElement("input"); c.type = "checkbox";
      l.append(c, " Hamma uchun ham o‘chirilsin");
      if (m.classList.contains("me") || box.dataset.admin === "1") d.appendChild(l);
      item("🗑 O‘chirish", async () => { if (await api("/msg/" + m.dataset.id + "/delete/", { all: c.checked ? "1" : "0" })) m.remove(); });
    });
  }
  // uzoq bosish (rasm va video xabarlarda ham menyu)
  box.addEventListener("contextmenu", (e) => { const m = e.target.closest(".m[data-id]"); if (!m) return; e.preventDefault(); if (!document.querySelector("dialog.menu[open]")) m.dispatchEvent(new CustomEvent("click", { bubbles: true })); });
  box.addEventListener("click", (e) => {
    const m = e.target.closest(".m[data-id]"); if (!m) return;
    if (e.target.closest(".mdel")) return askDelete(m);
    if (e.target.closest("a,video,audio,img,button")) return;
    const sp = m.querySelector("span"), text = sp ? sp.textContent : "", url = "/msg/" + m.dataset.id + "/act/";
    sheet((item, d) => {
      const row = document.createElement("div"); row.className = "rxrow";
      ["👍", "❤️", "😁", "🎉", "🤝", "👌", "🔥"].forEach((em) => { const b = document.createElement("button"); b.type = "button"; b.textContent = em; b.onclick = async () => { d.close(); if (await api("/msg/" + m.dataset.id + "/react/", { emoji: em })) paint(); }; row.appendChild(b); });
      d.appendChild(row);
      item("↩ Javob yozish", () => { $("t").value = "↪ “" + (text || "Media").slice(0, 40) + "” — "; $("t").focus(); });
      if (text) item("📋 Nusxa olish", () => navigator.clipboard.writeText(text).catch(() => alert("Nusxalab bo‘lmadi")));
      item("➡ Uzatish", async () => {
        const list = (await (await fetch("/rooms.json")).json()).rooms;
        sheet((add) => list.forEach((r) => add(r.name, async () => (await api(url, { act: "forward", room: r.id })) && alert("Uzatildi"))));
      });
      item("📌 Qadash", async () => (await api(url, { act: "pin" })) && location.reload());
      if (m.classList.contains("me") && text) item("✏ Tahrirlash", () => sheet((add, d) => {
        const i = document.createElement("textarea"); i.value = text; i.rows = 3; d.appendChild(i);
        add("Saqlash", async () => { if (await api(url, { act: "edit", text: i.value })) { sp.textContent = i.value.trim(); linkify(sp); } });
      }));
      if (window.SAVED !== window.ROOM) item("🔖 Saqlangan xabarlarga", async () => (await api(url, { act: "forward", room: window.SAVED })) && alert("Saqlandi"));
      item("🗑 O‘chirish", () => askDelete(m));
    });
  });
  // boshqalar o'chirgan / tahrirlagan xabarlar yangilanadi
  setInterval(async () => {
    const list = [...box.querySelectorAll(".m[data-id]")].slice(-200); if (!list.length || document.hidden) return;
    const r = await fetch("/r/" + window.ROOM + "/state/?ids=" + list.map((d) => d.dataset.id).join(",")).catch(() => null);
    if (!r || !r.ok) return;
    const now = (await r.json()).messages;
    list.forEach((d) => {
      const t = now[d.dataset.id], sp = d.querySelector("span");
      if (t === undefined) d.remove(); else if (sp && sp.textContent !== t) { sp.textContent = t; linkify(sp); }
    });
  }, 5000);
  // sana ajratgichlari
  const un = $("unpin");
  if (un) un.onclick = async () => {
    const m = box.querySelector(".m[data-id]");
    if (m && (await api("/msg/" + m.dataset.id + "/act/", { act: "unpin" }))) un.parentElement.remove();
  };
  const today = () => { const d = new Date(); return d.getDate() + "-" + ["Yanvar","Fevral","Mart","Aprel","May","Iyun","Iyul","Avgust","Sentabr","Oktabr","Noyabr","Dekabr"][d.getMonth()]; };
  const dates = () => {
    let last = "";
    box.querySelectorAll(".m").forEach((m) => {
      const d = m.dataset.d || (m.dataset.d = today());
      if (d !== last && !m.previousElementSibling?.classList.contains("day")) { const x = document.createElement("div"); x.className = "day"; x.textContent = d; m.before(x); }
      last = d;
    });
  };
  dates(); new MutationObserver(dates).observe(box, { childList: true });

  let lastTyping = 0;
  $("t").addEventListener("input", () => {
    const n = Date.now();
    if (n - lastTyping > 2000 && ws.readyState === 1) { lastTyping = n; ws.send('{"typing":true}'); }
  });
  let sending = false;
  $("f").addEventListener("submit", async (e) => {
    e.preventDefault();
    const t = $("t").value.trim(); if (!t || sending) return;
    sending = true; $("t").value = "";
    const tmp = document.createElement("div"), sp = document.createElement("span"), tm = document.createElement("time");
    tmp.className = "m me"; sp.textContent = t; tm.textContent = "🕓"; tmp.append(sp, tm); box.appendChild(tmp); box.scrollTop = box.scrollHeight;
    const r = await fetch("/r/" + window.ROOM + "/send/", { method: "POST", headers: { "X-CSRFToken": CSRF }, body: new URLSearchParams({ text: t }) }).catch(() => null);
    sending = false; tmp.remove();
    const j = r && (await r.json().catch(() => null));
    if (r && r.ok && j) { add(j); box.scrollTop = box.scrollHeight; return; }
    $("t").value = t; alert((j && j.error) || "Yuborilmadi (xato " + (r ? r.status : "internet") + ")");
  });
  setInterval(async () => {
    if (ws.readyState === 1 || document.hidden) return;
    const last = Math.max(0, ...[...box.querySelectorAll(".m[data-id]")].map((d) => +d.dataset.id));
    const r = await fetch("/r/" + window.ROOM + "/new/?after=" + last).catch(() => null);
    if (r && r.ok) (await r.json()).messages.forEach(add);
  }, 3000);

  // ---- Fayl, rasm, video va ovozli xabar
  async function sendFile(blob, name) {
    const fd = new FormData();
    fd.append("image", blob, name); fd.append("text", $("t").value.trim()); $("t").value = "";
    const r = await fetch("/r/" + window.ROOM + "/upload/", { method: "POST", headers: { "X-CSRFToken": CSRF }, body: fd }).catch(() => null);
    if (!r || !r.ok) alert("Fayl yuborilmadi (20 MB gacha)");
  }
  const file = $("file");
  file.addEventListener("change", () => { const f = file.files[0]; if (f) sendFile(f, f.name); file.value = ""; });
  // klaviatura yoki buferdan qo'yilgan GIF/rasm
  $("t").addEventListener("paste", (e) => { const f = [...e.clipboardData.files][0]; if (f) { e.preventDefault(); sendFile(f, f.name); } });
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
        const blob = new Blob(parts, { type }), bar = document.createElement("div");
        bar.className = "vprev";
        bar.innerHTML = '<audio controls></audio><button type="button" class="btn ghost">🗑 O‘chirish</button><button type="button" class="btn">Yuborish</button>';
        bar.querySelector("audio").src = URL.createObjectURL(blob);
        const [del, ok] = bar.querySelectorAll("button");
        del.onclick = () => bar.remove();
        ok.onclick = () => { bar.remove(); sendFile(blob, "ovoz." + type.split("/")[1]); };
        $("f").before(bar);
      };
      recorder.start(); $("rec").classList.add("on");
    } catch (e) { alert("Mikrofonga ruxsat bering"); }
  };
})();
