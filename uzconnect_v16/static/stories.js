/* Hikoyalar: 24 soatlik rasm/video */
(function () {
  const $ = (s) => document.querySelector(s);
  const ring = $("#stories"), addBtn = $("#addstory");
  const post = (url, body) => fetch(url, { method: "POST", headers: { "X-CSRFToken": CSRF }, body });
  const ago = (ts) => { const s = Date.now() / 1000 - ts; return s < 60 ? T.now : s < 3600 ? Math.floor(s / 60) + " " + T.min : Math.floor(s / 3600) + " " + T.hour; };
  const avImg = (el, id) => { el.innerHTML = "<img alt=''>"; el.firstChild.src = UC.avatar(id); };
  let groups = [];

  const file = document.createElement("input");
  file.type = "file"; file.accept = "image/*,video/*"; file.hidden = true; document.body.appendChild(file);
  const post2 = document.createElement("input");
  post2.type = "file"; post2.accept = "image/*,video/*"; post2.hidden = true; document.body.appendChild(post2);
  post2.onchange = async () => {
    const f = post2.files[0]; post2.value = ""; if (!f) return;
    const fd = new FormData(); fd.append("video", f, f.name); fd.append("caption", (prompt("Izoh (#hashtag ham mumkin)") || "").slice(0, 200));
    const c = document.cookie.match(/csrftoken=([^;]+)/);
    const r = await fetch("/video/upload/", { method: "POST", headers: { "X-CSRFToken": c ? c[1] : window.CSRF }, body: fd }).catch(() => null);
    if (r && r.ok) location.href = "/videos/"; else alert("Joylanmadi: rasm 8 MB gacha, video hajmini tekshiring");
  };
  const pick = () => {
    const d = document.createElement("dialog"); d.className = "cap menu";
    [["📷 Hikoya", () => file.click()], ["🖼 Lentaga rasm yoki video", () => post2.click()], ["Bekor qilish", null]].forEach(([t, fn]) => {
      const b = document.createElement("button"); b.type = "button"; b.className = "btn ghost"; b.textContent = t; b.onclick = () => { d.close(); if (fn) fn(); }; d.appendChild(b); });
    d.addEventListener("close", () => d.remove()); document.body.appendChild(d); d.showModal();
  };
  if (addBtn) addBtn.addEventListener("click", pick);

  async function load() {
    if (!ring) return;
    try { groups = (await (await fetch("/stories/")).json()).groups; render(); } catch (e) {}
  }
  function bubble(name, uid, g, isMe) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "st " + (!g ? "none" : g.unseen ? "new" : "seen");
    b.innerHTML = '<span class="ring"><span class="av"></span></span><small></small>';
    avImg(b.querySelector(".av"), uid);
    const lastItem = g && g.items[g.items.length - 1];
    if (lastItem && lastItem.kind === "image") b.querySelector(".av img").src = "/story/" + lastItem.id + "/media/";
    b.querySelector("small").textContent = isMe ? T.your_story : name;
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
    ring.appendChild(bubble(T.you, ME.id, groups.find((g) => g.me), true));
    groups.filter((g) => !g.me).forEach((g) => ring.appendChild(bubble(g.name, g.id, g, false)));
  }

  // ---------- Ko'rish oynasi ----------
  const sv = document.createElement("div");
  sv.id = "sv"; sv.hidden = true;
  sv.innerHTML = '<div class="sbars"></div><div class="shead"><div class="av"></div><div class="sinfo"><b></b><small></small></div>' +
    '<button class="ico" id="sx"><svg class="i"><use href="#i-x"/></svg></button></div>' +
    '<div class="smedia"></div><div class="scap"></div><div class="sfoot"></div><div class="tapl"></div><div class="tapr"></div>';
  document.body.appendChild(sv);
  sv.querySelector("#sx").setAttribute("aria-label", T.close);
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
    const old = sv.querySelector(".scom"); if (old) { old.remove(); paused = false; }
    cancelAnimationFrame(raf);
    const g = groups[gi], it = g.items[ii];
    bars.innerHTML = g.items.map((_, k) => '<i><b style="width:' + (k < ii ? 100 : 0) + '%"></b></i>').join("");
    avImg(sv.querySelector(".shead .av"), g.id);
    sv.querySelector(".sinfo b").textContent = g.me ? T.your_story_title : g.name;
    sv.querySelector(".sinfo small").textContent = ago(it.ts);
    media.innerHTML = ""; dur = 5500; paused = false;
    let el;
    if (it.kind === "video") {
      el = document.createElement("video"); el.playsInline = true; el.autoplay = true;
      el.onloadedmetadata = () => { dur = (el.duration || 10) * 1000; };
      el.onended = next;
      const snd = document.createElement("button"); snd.type = "button"; snd.textContent = "🔇 Ovozni yoqish"; snd.className = "sndbtn";
      snd.onclick = (e) => { e.stopPropagation(); el.muted = false; el.play(); snd.remove(); };
      setTimeout(() => el.play().catch(() => { el.muted = true; el.play().catch(() => {}); media.appendChild(snd); }), 0);
    } else el = document.createElement("img");
    el.src = "/story/" + it.id + "/media/" + (it.kind === "video" ? "#t=0.1" : ""); el.preload = "auto"; el.alt = ""; media.appendChild(el); cur = el;
    cap.textContent = it.caption || ""; cap.hidden = !it.caption;
    foot.innerHTML = g.me ? '<span class="pill">👁 ' + it.views + '</span>' : "";
    if (!g.me && !it.seen) { it.seen = true; post("/story/" + it.id + "/seen/"); }
    reactions(g, it);
    elapsed = 0; last = performance.now(); raf = requestAnimationFrame(tick);
  }
  async function reactions(g, it, body) {
    const csrf = (document.cookie.match(/csrftoken=([^;]+)/) || [])[1] || window.CSRF;
    const r = await fetch("/story/" + it.id + "/react/", body ? { method: "POST", headers: { "X-CSRFToken": csrf }, body: new URLSearchParams(body) } : {});
    const d = await r.json().catch(() => null);
    if (!d || g.items[ii] !== it) return;
    if (d.error) return alert(d.error);
    if (d.deleted) { g.items.splice(ii, 1); if (!g.items.length) { groups.splice(gi, 1); closeViewer(); } else { ii = Math.min(ii, g.items.length - 1); show(); } return; }
    foot.querySelectorAll(".rx").forEach((e) => e.remove());
    const btn = (parent, text, fn) => { const b = document.createElement("button"); b.type = "button"; b.className = "pill rx"; b.textContent = text; b.onclick = (e) => { e.stopPropagation(); fn(); }; parent.appendChild(b); return b; };
    btn(foot, (d.liked ? "❤️ " : "🤍 ") + d.likes, () => reactions(g, it, { act: "like" }));
    const panel = () => {
      hold(true); const old = sv.querySelector(".scom"); if (old) old.remove();
      const box = document.createElement("div"); box.className = "scom";
      btn(box, "✕ Yopish", () => { box.remove(); hold(false); });
      d.comments.forEach((c) => { const p = document.createElement("p"); p.textContent = "@" + c.user + ": " + c.text; if (c.del) btn(p, "🗑", async () => { box.remove(); await reactions(g, it, { act: "uncomment", id: c.id }); hold(false); }); box.appendChild(p); });
      const inp = document.createElement("input"); inp.placeholder = "Izoh yozing…"; inp.maxLength = 300; box.appendChild(inp);
      btn(box, "Yuborish", async () => { if (!inp.value.trim()) return; box.remove(); await reactions(g, it, { act: "comment", text: inp.value }); hold(false); });
      sv.appendChild(box);
    };
    btn(foot, "💬 " + d.comments.length, panel);
    if (d.mine) {
      btn(foot, "✏️", () => { const t = prompt("Yozuvni tahrirlash", it.caption || ""); if (t === null) return; it.caption = t; cap.textContent = t; cap.hidden = !t; reactions(g, it, { act: "edit", text: t }); });
      btn(foot, "🗑", () => { if (confirm(T.story_del)) reactions(g, it, { act: "delete" }); });
    }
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
  sheet.innerHTML = '<div class="spanel"><div class="spv"></div><input id="scap" maxlength="200">' +
    '<div class="srow"><button type="button" class="btn ghost" id="scancel"></button><button type="button" class="btn" id="sshare"></button></div></div>';
  document.body.appendChild(sheet);
  sheet.querySelector("#scap").placeholder = T.caption_ph;
  sheet.querySelector("#scancel").textContent = T.cancel; sheet.querySelector("#sshare").textContent = T.share;
  let pending = null;
  const closeSheet = () => { sheet.hidden = true; sheet.querySelector(".spv").innerHTML = ""; pending = null; document.body.classList.remove("noscroll"); };
  sheet.querySelector("#scancel").onclick = closeSheet;
  sheet.querySelector("#sshare").onclick = async () => {
    if (!pending) return;
    const btn = sheet.querySelector("#sshare"); btn.disabled = true; btn.textContent = T.uploading;
    const fd = new FormData();
    fd.append("media", pending.blob, pending.name); fd.append("caption", sheet.querySelector("#scap").value.trim());
    const r = await post("/story/upload/", fd);
    btn.disabled = false; btn.textContent = T.share;
    if (!r.ok) { const d = await r.json().catch(() => ({})); return alert(d.error && d.error.includes(" ta ") ? d.error : T.story_err); }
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
      if (f.size > 60 * 1024 * 1024) return alert(T.story_big);
      if ((await videoLen(f).then((d) => (isFinite(d) ? d : 0))) > 81) return alert(T.story_long);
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
    sheet.querySelectorAll(".sedit").forEach((e) => e.remove());
    if (el.tagName === "IMG") editor(el, blob);
    const pv = sheet.querySelector(".spv"); pv.innerHTML = ""; pv.appendChild(el);
    sheet.querySelector("#scap").value = ""; sheet.hidden = false; document.body.classList.add("noscroll");
  });
  // Rasmni tahrirlash: burish, filtr, yozuv
  async function editor(img, original) {
    const bmp = await createImageBitmap(original).catch(() => null);
    if (!bmp) return;
    const st = { rot: 0, f: 0, text: "" };
    const F = [["Asl", null], ["Iliq", "#ff9a3c"], ["Salqin", "#2ab6ff"], ["Registon", "#c9a227"], ["Oq-qora", "#808080"]];
    const draw = () => {
      const c = document.createElement("canvas"), x = c.getContext("2d"), side = st.rot % 2;
      c.width = side ? bmp.height : bmp.width; c.height = side ? bmp.width : bmp.height;
      x.translate(c.width / 2, c.height / 2); x.rotate(st.rot * Math.PI / 2); x.drawImage(bmp, -bmp.width / 2, -bmp.height / 2); x.setTransform(1, 0, 0, 1, 0, 0);
      if (F[st.f][1]) { x.globalCompositeOperation = st.f === 4 ? "saturation" : "soft-light"; x.fillStyle = F[st.f][1]; x.fillRect(0, 0, c.width, c.height); x.globalCompositeOperation = "source-over"; }
      if (st.text) { const size = c.width / 12; x.font = "bold " + size + "px sans-serif"; x.textAlign = "center"; x.lineWidth = size / 6; x.strokeStyle = "rgba(0,0,0,.65)"; x.fillStyle = "#fff"; x.strokeText(st.text, c.width / 2, c.height * 0.82, c.width * 0.94); x.fillText(st.text, c.width / 2, c.height * 0.82, c.width * 0.94); }
      c.toBlob((b) => { pending = { blob: b, name: "story.jpg" }; img.src = URL.createObjectURL(b); }, "image/jpeg", 0.9);
    };
    const bar = document.createElement("div"); bar.className = "sedit";
    [["⟳ Burish", () => { st.rot = (st.rot + 1) % 4; }], ["🎨 Filtr", (b) => { st.f = (st.f + 1) % F.length; b.textContent = "🎨 " + F[st.f][0]; }],
     ["Aa Yozuv", () => { const t = prompt("Rasm ustiga yozuv", st.text); if (t !== null) st.text = t.slice(0, 60); }]].forEach(([n, fn]) => {
      const b = document.createElement("button"); b.type = "button"; b.textContent = n; b.onclick = () => { fn(b); draw(); }; bar.appendChild(b); });
    sheet.querySelector(".spv").after(bar);
  }
  load();
})();
