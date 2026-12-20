/* Hikoyalar: 24 soatlik rasm/video. Ko'rish, qo'shish, o'chirish */
(function () {
  const $ = (s) => document.querySelector(s);
  const ring = $("#stories"), addBtn = $("#addstory");
  const post = (url, body) => fetch(url, { method: "POST", headers: { "X-CSRFToken": CSRF }, body });
  const letter = (n) => (n[0] || "?").toUpperCase();
  const ago = (ts) => { const s = Date.now() / 1000 - ts; return s < 60 ? "hozir" : s < 3600 ? Math.floor(s / 60) + " daq" : Math.floor(s / 3600) + " soat"; };
  let groups = [];

  const file = document.createElement("input");
  file.type = "file"; file.accept = "image/*,video/*"; file.hidden = true; document.body.appendChild(file);
  const pick = () => file.click();
  if (addBtn) addBtn.addEventListener("click", pick);

  async function load() {
    if (!ring) return;
    try { groups = (await (await fetch("/stories/")).json()).groups; render(); } catch (e) {}
  }
  function bubble(name, g, isMe) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "st " + (!g ? "none" : g.unseen ? "new" : "seen");
    b.innerHTML = '<span class="ring"><span class="av"></span></span><small></small>';
    b.querySelector(".av").textContent = letter(name);
    b.querySelector("small").textContent = isMe ? "Hikoyangiz" : name;
    if (isMe) {
      const p = document.createElement("span"); p.className = "plus"; p.innerHTML = '<svg class="i"><use href="#i-plus"/></svg>';
      p.onclick = (e) => { e.stopPropagation(); pick(); };
      b.querySelector(".ring").appendChild(p);
    }
    b.onclick = () => (g ? openViewer(groups.indexOf(g)) : pick());
    return b;
  }
  function render() {
    ring.innerHTML = "";
    const mine = groups.find((g) => g.me);
    ring.appendChild(bubble("Siz", mine, true));
    groups.filter((g) => !g.me).forEach((g) => ring.appendChild(bubble(g.name, g, false)));
  }

  // ---------- Ko'rish oynasi ----------
  const sv = document.createElement("div");
  sv.id = "sv"; sv.hidden = true;
  sv.innerHTML = '<div class="sbars"></div><div class="shead"><div class="av"></div><div class="sinfo"><b></b><small></small></div>' +
    '<button class="ico" id="sx" aria-label="Yopish"><svg class="i"><use href="#i-x"/></svg></button></div>' +
    '<div class="smedia"></div><div class="scap"></div><div class="sfoot"></div><div class="tapl"></div><div class="tapr"></div>';
  document.body.appendChild(sv);
  const bars = sv.querySelector(".sbars"), media = sv.querySelector(".smedia"), cap = sv.querySelector(".scap"), foot = sv.querySelector(".sfoot");
  let gi = 0, ii = 0, raf = 0, elapsed = 0, last = 0, dur = 5500, paused = false, cur = null;

  function openViewer(i) {
    gi = i; const g = groups[gi]; ii = Math.max(0, g.items.findIndex((x) => !x.seen));
    sv.hidden = false; document.body.classList.add("noscroll"); show();
  }
  function closeViewer() {
    cancelAnimationFrame(raf); media.innerHTML = ""; sv.hidden = true;
    document.body.classList.remove("noscroll"); load();
  }
  function show() {
    cancelAnimationFrame(raf);
    const g = groups[gi], it = g.items[ii];
    bars.innerHTML = g.items.map((_, k) => '<i><b style="width:' + (k < ii ? 100 : 0) + '%"></b></i>').join("");
    sv.querySelector(".shead .av").textContent = letter(g.name);
    sv.querySelector(".sinfo b").textContent = g.me ? "Sizning hikoyangiz" : g.name;
    sv.querySelector(".sinfo small").textContent = ago(it.ts);
    media.innerHTML = ""; dur = 5500; paused = false;
    let el;
    if (it.kind === "video") {
      el = document.createElement("video"); el.playsInline = true; el.autoplay = true;
      el.onloadedmetadata = () => { dur = (el.duration || 10) * 1000; };
      el.onended = next;
      el.play && el.play().catch(() => { el.muted = true; el.play().catch(() => {}); });
    } else el = document.createElement("img");
    el.src = "/story/" + it.id + "/media/"; el.alt = ""; media.appendChild(el); cur = el;
    cap.textContent = it.caption || ""; cap.hidden = !it.caption;
    foot.innerHTML = "";
    if (g.me) {
      foot.innerHTML = '<span class="pill"><svg class="i"><use href="#i-eye"/></svg>' + it.views + '</span>' +
        '<button class="ico" id="sdel" aria-label="O\'chirish"><svg class="i"><use href="#i-trash"/></svg></button>';
      foot.querySelector("#sdel").onclick = async (e) => {
        e.stopPropagation(); if (!confirm("Hikoyani o'chiramizmi?")) return;
        await post("/story/" + it.id + "/delete/");
        g.items.splice(ii, 1);
        if (!g.items.length) { groups.splice(gi, 1); closeViewer(); } else { ii = Math.min(ii, g.items.length - 1); show(); }
      };
    } else if (!it.seen) { it.seen = true; post("/story/" + it.id + "/seen/"); }
    elapsed = 0; last = performance.now(); raf = requestAnimationFrame(tick);
  }
  function tick(t) {
    if (!paused) elapsed = cur.tagName === "VIDEO" && cur.currentTime ? cur.currentTime * 1000 : elapsed + (t - last);
    last = t;
    const p = Math.min(elapsed / dur, 1);
    const b = bars.children[ii]; if (b) b.firstChild.style.width = p * 100 + "%";
    if (p >= 1) return next();
    raf = requestAnimationFrame(tick);
  }
  function next() {
    const g = groups[gi];
    if (ii < g.items.length - 1) { ii++; show(); }
    else if (gi < groups.length - 1) { gi++; ii = 0; show(); }
    else closeViewer();
  }
  function prev() { if (ii > 0) { ii--; show(); } else if (gi > 0) { gi--; ii = 0; show(); } else show(); }
  function hold(on) { paused = on; if (cur && cur.tagName === "VIDEO") on ? cur.pause() : cur.play().catch(() => {}); }
  [[".tapl", prev], [".tapr", next]].forEach(([sel, fn]) => {
    const z = sv.querySelector(sel); let t0 = 0;
    z.addEventListener("pointerdown", () => { t0 = Date.now(); hold(true); });
    z.addEventListener("pointerup", () => { hold(false); if (Date.now() - t0 < 250) fn(); });
    z.addEventListener("pointercancel", () => hold(false));
  });
  let sy = null;
  sv.addEventListener("pointerdown", (e) => (sy = e.clientY));
  sv.addEventListener("pointerup", (e) => { if (sy !== null && e.clientY - sy > 130) closeViewer(); sy = null; });
  sv.querySelector("#sx").onclick = closeViewer;
  document.addEventListener("keydown", (e) => {
    if (sv.hidden) return;
    if (e.key === "Escape") closeViewer(); else if (e.key === "ArrowRight") next(); else if (e.key === "ArrowLeft") prev();
  });

  // ---------- Hikoya qo'shish ----------
  const sheet = document.createElement("div");
  sheet.id = "ss"; sheet.hidden = true;
  sheet.innerHTML = '<div class="spanel"><div class="spv"></div><input id="scap" maxlength="200" placeholder="Izoh qo\'shing (ixtiyoriy)">' +
    '<div class="srow"><button type="button" class="btn ghost" id="scancel">Bekor qilish</button><button type="button" class="btn" id="sshare">Ulashish</button></div></div>';
  document.body.appendChild(sheet);
  let pending = null;
  const closeSheet = () => { sheet.hidden = true; sheet.querySelector(".spv").innerHTML = ""; pending = null; document.body.classList.remove("noscroll"); };
  sheet.querySelector("#scancel").onclick = closeSheet;
  sheet.querySelector("#sshare").onclick = async () => {
    if (!pending) return;
    const btn = sheet.querySelector("#sshare"); btn.disabled = true; btn.textContent = "Yuklanmoqda…";
    const fd = new FormData();
    fd.append("media", pending.blob, pending.name); fd.append("caption", sheet.querySelector("#scap").value.trim());
    const r = await post("/story/upload/", fd);
    btn.disabled = false; btn.textContent = "Ulashish";
    if (!r.ok) return alert("Yuborilmadi. Rasm 8 MB, video 25 MB gacha va 30 soniyadan oshmasligi kerak.");
    closeSheet(); load();
  };
  const videoLen = (f) => new Promise((res) => {
    const v = document.createElement("video"); v.preload = "metadata";
    v.onloadedmetadata = () => res(v.duration); v.onerror = () => res(0); v.src = URL.createObjectURL(f);
  });
  file.addEventListener("change", async () => {
    const f = file.files[0]; file.value = ""; if (!f) return;
    let blob = f, name = f.name, el;
    if (f.type.startsWith("video/")) {
      if (f.size > 25 * 1024 * 1024) return alert("Video 25 MB dan oshmasligi kerak");
      if ((await videoLen(f)) > 31) return alert("Video 30 soniyadan oshmasligi kerak");
      el = document.createElement("video"); el.src = URL.createObjectURL(f); el.muted = true; el.loop = true; el.autoplay = true; el.playsInline = true;
    } else {
      try {
        const bmp = await createImageBitmap(f, { imageOrientation: "from-image" });
        const s = Math.min(1, 1080 / Math.max(bmp.width, bmp.height));
        const c = document.createElement("canvas"); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
        c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
        blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.85)); name = "story.jpg";
      } catch (e) {}
      el = document.createElement("img"); el.src = URL.createObjectURL(blob);
    }
    pending = { blob, name };
    const pv = sheet.querySelector(".spv"); pv.innerHTML = ""; pv.appendChild(el);
    sheet.querySelector("#scap").value = ""; sheet.hidden = false; document.body.classList.add("noscroll");
  });
  load();
})();
