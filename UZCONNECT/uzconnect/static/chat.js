(function () {
  const $ = (id) => document.getElementById(id);
  const CSRF = window.CSRF || "";
  const box = $("msgs");
  const wsUrl = (p) => (location.protocol === "https:" ? "wss://" : "ws://") + location.host + p;

  if (window.ROOM) document.body.classList.add("has-room");
  if (box) box.scrollTop = box.scrollHeight;

  const dmTo = async (u) => {
    const r = await fetch("/dm/" + encodeURIComponent(u) + "/", { method: "POST", headers: { "X-CSRFToken": CSRF } });
    if (r.ok) { const d = await r.json(); if (d.url) location.href = d.url; }
  };
  const pdm = $("pdm");
  if (pdm) pdm.onclick = () => dmTo(pdm.dataset.u);

  // Qidiruv (@login yoki UZ-ID)
  let qTimer;
  const q = $("q");
  if (q) {
    q.addEventListener("input", () => {
      clearTimeout(qTimer);
      qTimer = setTimeout(async () => {
        const res = $("res"); if (!res) return;
        res.innerHTML = "";
        const val = q.value.trim();
        if (!val) return;
        const r = await fetch("/users/?q=" + encodeURIComponent(val));
        if (!r.ok) return;
        const users = (await r.json()).users || [];
        users.forEach((u) => {
          const b = document.createElement("button");
          b.type = "button";
          b.className = "room-item";
          b.style.width = "100%";
          b.innerHTML = `<img class="av sm" src="/avatar/${u.id}/" alt=""><span class="rmeta"><b>@${u.name}</b><small>${u.uc_id}</small></span>`;
          b.onclick = () => dmTo(u.name);
          res.appendChild(b);
        });
      }, 220);
    });
  }


  // Kontaktlardan / yaqinlarni guruh yoki kanalga qo'shish
  async function loadMatchedContacts(phones = []) {
    const boxC = $("contactsMatched"); if (!boxC) return;
    boxC.innerHTML = "<small>Qidirilmoqda...</small>";
    const r = await fetch("/contacts/sync/", {
      method: "POST",
      headers: { "X-CSRFToken": CSRF, "Content-Type": "application/json" },
      body: JSON.stringify({ phones })
    });
    if (!r.ok) return;
    const d = await r.json();
    const list = (d.matched && d.matched.length) ? d.matched : (d.others || []);
    boxC.innerHTML = "";
    if (!list.length) { boxC.innerHTML = "<small>UzConnect’da foydalanuvchi topilmadi.</small>"; return; }
    list.forEach((u) => {
      const row = document.createElement("div");
      row.className = "room-item";
      row.style.justifyContent = "space-between";
      row.innerHTML = `<span class="row"><img class="av sm" src="/avatar/${u.id}/" alt=""><span class="rmeta"><b>@${u.username}</b><small>${u.uc_id} ${u.phone || ""}</small></span></span><button class="btn sm" type="button">Qo‘shish</button>`;
      row.querySelector("button").onclick = async () => {
        const rr = await fetch("/r/" + encodeURIComponent(window.ROOM) + "/add-member/", {
          method: "POST",
          headers: { "X-CSRFToken": CSRF, "Content-Type": "application/json" },
          body: JSON.stringify({ user: u.username })
        });
        if (rr.ok) { row.querySelector("button").textContent = "Qo‘shildi ✓"; row.querySelector("button").disabled = true; }
      };
      boxC.appendChild(row);
    });
  }

  if ($("openAddMember") && $("addMemberModal")) {
    $("openAddMember").onclick = () => { $("addMemberModal").hidden = false; loadMatchedContacts([]); };
  }
  if ($("closeAddMember") && $("addMemberModal")) $("closeAddMember").onclick = () => ($("addMemberModal").hidden = true);
  if ($("btnPickContacts")) {
    $("btnPickContacts").onclick = async () => {
      if ("contacts" in navigator && navigator.contacts && navigator.contacts.select) {
        try {
          const picked = await navigator.contacts.select(["tel"], { multiple: true });
          const phones = picked.flatMap((c) => c.tel || []);
          await loadMatchedContacts(phones);
          return;
        } catch (_) {}
      }
      alert("Brauzeringizda Contact Picker cheklangan. @login, UZ-ID yoki telefon orqali qo‘shishingiz mumkin.");
      await loadMatchedContacts([]);
    };
  }
  if ($("addMemberSubmit")) {
    $("addMemberSubmit").onclick = async () => {
      const val = ($("addMemberInput") && $("addMemberInput").value.trim()) || "";
      if (!val) return;
      const r = await fetch("/r/" + encodeURIComponent(window.ROOM) + "/add-member/", {
        method: "POST",
        headers: { "X-CSRFToken": CSRF, "Content-Type": "application/json" },
        body: JSON.stringify({ user: val })
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.ok) { alert(`@${d.username} qo‘shildi`); $("addMemberInput").value = ""; }
      else alert(d.error || "Topilmadi");
    };
  }

  // Modallar
  if ($("openCreateRoom") && $("createRoomModal")) $("openCreateRoom").onclick = () => ($("createRoomModal").hidden = false);
  if ($("closeCreateRoom") && $("createRoomModal")) $("closeCreateRoom").onclick = () => ($("createRoomModal").hidden = true);
  if ($("openAdminModal") && $("adminModal")) $("openAdminModal").onclick = () => ($("adminModal").hidden = false);
  if ($("closeAdminModal") && $("adminModal")) $("closeAdminModal").onclick = () => ($("adminModal").hidden = true);
  if ($("applyAdmin")) {
    $("applyAdmin").onclick = async () => {
      const fd = new FormData();
      fd.append("username", $("adminUser").value.trim());
      fd.append("action", $("adminAction").value);
      const r = await fetch("/r/" + encodeURIComponent(window.ROOM) + "/admin/", { method: "POST", headers: { "X-CSRFToken": CSRF }, body: fd });
      if (r.ok) { alert("Saqlandi"); $("adminModal").hidden = true; }
    };
  }

  if (!window.ROOM || !box) return;
  const me = box.dataset.me;
  const isGroup = box.dataset.group === "1";

  // Emoji
  const btnEmoji = $("btnEmoji"), emojiBar = $("emojiBar"), inp = $("t");
  if (btnEmoji && emojiBar) {
    btnEmoji.onclick = () => (emojiBar.hidden = !emojiBar.hidden);
    emojiBar.querySelectorAll("span").forEach((sp) => {
      sp.onclick = () => { if (inp) { inp.value += sp.textContent; inp.focus(); } };
    });
  }

  function renderMsg(m) {
    if (m.delete_id) {
      const el = box.querySelector(`.m[data-id="${m.delete_id}"]`);
      if (el) el.remove();
      return;
    }
    if (m.typing) {
      const ty = $("typing");
      if (ty && m.typing !== me) { ty.textContent = m.typing + " yozmoqda..."; setTimeout(() => { ty.textContent = ""; }, 2500); }
      return;
    }
    if (box.querySelector(`.m[data-id="${m.id}"]`)) return;
    const d = document.createElement("div");
    d.className = "m" + (m.user === me ? " me" : "");
    d.dataset.id = m.id;
    if (isGroup && m.user !== me) {
      const sm = document.createElement("small");
      sm.innerHTML = `<a href="/profile/${m.user}/">@${m.user}</a>`;
      d.appendChild(sm);
    }
    if (m.kind === "image" || m.kind === "gif") {
      if (m.media) { const img = document.createElement("img"); img.src = m.media; d.appendChild(img); }
    } else if (m.kind === "video") {
      if (m.media) { const v = document.createElement("video"); v.src = m.media; v.controls = true; v.playsInline = true; d.appendChild(v); }
    } else if (m.kind === "circle") {
      if (m.media) { const v = document.createElement("video"); v.className = "circle-note"; v.src = m.media; v.controls = true; v.autoplay = true; v.loop = true; v.playsInline = true; d.appendChild(v); }
    } else if (m.kind === "audio") {
      if (m.media) { const a = document.createElement("audio"); a.src = m.media; a.controls = true; d.appendChild(a); }
    } else if (m.kind === "file" && m.media) {
      const a = document.createElement("a");
      a.className = "file-card";
      a.href = m.media;
      a.download = m.filename || "file";
      const kb = m.filesize ? ` (${Math.max(1, Math.round(m.filesize / 1024))} KB)` : "";
      a.textContent = `📦 ${m.filename || "Fayl"}${kb} — Yuklab olish`;
      d.appendChild(a);
    } else if (m.kind === "location" && m.lat != null) {
      const a = document.createElement("a");
      a.className = "loc-card";
      a.target = "_blank";
      a.href = `https://maps.google.com/?q=${m.lat},${m.lng}`;
      a.textContent = `📍 Lokatsiya: ${Number(m.lat).toFixed(4)}, ${Number(m.lng).toFixed(4)}`;
      d.appendChild(a);
    }
    if (m.text) { const sp = document.createElement("span"); sp.textContent = m.text; d.appendChild(sp); }
    const ft = document.createElement("div");
    ft.className = "m-foot";
    ft.innerHTML = `<time>${m.time || ""}</time>`;
    if (m.user === me || window.IS_ADMIN) {
      const btn = document.createElement("button");
      btn.className = "del-msg";
      btn.dataset.del = m.id;
      btn.textContent = "✕";
      ft.appendChild(btn);
    }
    d.appendChild(ft);
    box.appendChild(d);
    box.scrollTop = box.scrollHeight;
  }

  let ws;
  function connectChat() {
    ws = new WebSocket(wsUrl("/ws/chat/" + encodeURIComponent(window.ROOM) + "/"));
    ws.onmessage = (e) => { try { renderMsg(JSON.parse(e.data)); } catch (_) {} };
    ws.onclose = () => setTimeout(connectChat, 1500);
  }
  connectChat();

  box.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-del]");
    if (btn && ws && ws.readyState === 1) {
      ws.send(JSON.stringify({ delete_id: Number(btn.dataset.del) }));
    }
  });

  if (inp) {
    let lastT = 0;
    inp.addEventListener("input", () => {
      const now = Date.now();
      if (now - lastT > 2000 && ws && ws.readyState === 1) { lastT = now; ws.send('{"typing":true}'); }
    });
  }

  const form = $("f");
  if (form) {
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const txt = inp ? inp.value.trim() : "";
      if (!txt) return;
      if (ws && ws.readyState === 1) ws.send(JSON.stringify({ text: txt }));
      if (inp) inp.value = "";
    });
  }

  async function uploadMedia(blob, filename, kind, extra = {}) {
    const fd = new FormData();
    fd.append("kind", kind);
    fd.append("text", inp ? inp.value.trim() : "");
    if (blob) fd.append("media", blob, filename);
    Object.entries(extra).forEach(([k, v]) => fd.append(k, v));
    if (inp) inp.value = "";
    const r = await fetch("/r/" + encodeURIComponent(window.ROOM) + "/upload/", {
      method: "POST", headers: { "X-CSRFToken": CSRF }, body: fd
    });
    if (r.ok) {
      const d = await r.json();
      renderMsg(d);
    }
  }

  const file = $("file");
  if (file) {
    file.addEventListener("change", async () => {
      const f = file.files[0]; file.value = ""; if (!f) return;
      const lower = (f.name || "").toLowerCase();
      const isDoc = lower.endsWith(".zip") || lower.endsWith(".rar") || lower.endsWith(".7z") || lower.endsWith(".pdf") || lower.endsWith(".doc") || lower.endsWith(".docx") || lower.endsWith(".xls") || lower.endsWith(".xlsx") || lower.endsWith(".apk") || lower.endsWith(".txt");
      const kind = isDoc ? "file" : (f.type === "image/gif" ? "gif" : f.type.startsWith("video/") ? "video" : f.type.startsWith("audio/") ? "audio" : "image");
      await uploadMedia(f, f.name, kind);
    });
  }

  // Ovozli xabar (MediaRecorder)
  const btnVoice = $("btnVoice");
  let recAudio = null, audioChunks = [];
  if (btnVoice && navigator.mediaDevices) {
    btnVoice.onclick = async () => {
      if (!recAudio) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        recAudio = new MediaRecorder(stream);
        audioChunks = [];
        recAudio.ondataavailable = (e) => audioChunks.push(e.data);
        recAudio.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          const blob = new Blob(audioChunks, { type: "audio/webm" });
          await uploadMedia(blob, "voice.webm", "audio");
          recAudio = null;
          btnVoice.textContent = "🎤";
        };
        recAudio.start();
        btnVoice.textContent = "⏹";
      } else {
        recAudio.stop();
      }
    };
  }

  // 20 soniyalik aylana video (Video Note)
  const btnCircle = $("btnCircle");
  let recCircle = null, circleChunks = [];
  if (btnCircle && navigator.mediaDevices) {
    btnCircle.onclick = async () => {
      if (!recCircle) {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: 480, height: 480 }, audio: true });
        recCircle = new MediaRecorder(stream);
        circleChunks = [];
        recCircle.ondataavailable = (e) => circleChunks.push(e.data);
        recCircle.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          const blob = new Blob(circleChunks, { type: "video/webm" });
          await uploadMedia(blob, "circle.webm", "circle");
          recCircle = null;
          btnCircle.textContent = "⭕";
        };
        recCircle.start();
        btnCircle.textContent = "⏹";
        setTimeout(() => { if (recCircle && recCircle.state === "recording") recCircle.stop(); }, 20000);
      } else {
        recCircle.stop();
      }
    };
  }

  // Lokatsiya
  const btnLoc = $("btnLoc");
  if (btnLoc && navigator.geolocation) {
    btnLoc.onclick = () => {
      navigator.geolocation.getCurrentPosition(async (pos) => {
        await uploadMedia(null, "", "location", { lat: pos.coords.latitude, lng: pos.coords.longitude });
      }, () => alert("Lokatsiya ruxsati berilmadi."));
    };
  }
})();
