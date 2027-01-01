/* Videolar: Reels kabi vertikal lenta, yurak, izohlar, joylash */
(function () {
  const feed = document.getElementById("feed");
  if (!feed) return;
  const post = (url, body) => fetch(url, { method: "POST", headers: { "X-CSRFToken": CSRF }, body });
  const reels = () => [...feed.querySelectorAll(".reel")];
  let muted = false;

  // Ko'rinib turgan videoni avtomatik ijro etish
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    const v = e.target.querySelector("video");
    if (!v) return;
    if (e.isIntersecting && e.intersectionRatio > 0.6) { v.preload = "auto"; v.muted = muted; v.play().catch(() => { v.muted = true; v.play().catch(() => {}); }); }
    else { v.pause(); }
  }), { root: feed, threshold: [0, 0.6, 1] });
  reels().forEach((r) => io.observe(r));
  if (location.hash) { const t = document.querySelector(location.hash); if (t) t.scrollIntoView(); }

  const setSound = () => {
    reels().forEach((r) => { const rv = r.querySelector("video"); if (rv) rv.muted = muted; r.querySelector(".snd use").setAttribute("href", muted ? "#i-volx" : "#i-vol"); });
  };
  feed.addEventListener("click", async (e) => {
    const r = e.target.closest(".reel"); if (!r) return;
    const id = r.dataset.id, v = r.querySelector("video");
    if (e.target.closest(".like")) {
      const b = r.querySelector(".like"), j = await (await post("/video/" + id + "/like/")).json();
      b.classList.toggle("liked", j.liked); b.querySelector("span").textContent = j.count;
    } else if (e.target.closest(".cm")) openComments(id, r);
    else if (e.target.closest(".ed")) { const b = e.target.closest(".ed"), t = prompt("Video yozuvi", b.dataset.c), c = document.cookie.match(/csrftoken=([^;]+)/); if (t !== null) fetch("/video/" + b.closest(".reel").dataset.id + "/edit/", { method: "POST", headers: { "X-CSRFToken": c ? c[1] : window.CSRF }, body: new URLSearchParams({ caption: t }) }).then((r) => r.ok && location.reload()); }
    else if (e.target.closest(".sv")) { const b = e.target.closest(".sv"), c = document.cookie.match(/csrftoken=([^;]+)/); fetch("/video/" + b.closest(".reel").dataset.id + "/save/", { method: "POST", headers: { "X-CSRFToken": c ? c[1] : window.CSRF } }).then((r) => r.json()).then((d) => { b.firstElementChild.style.opacity = d.saved ? 1 : 0.45; }); }
    else if (e.target.closest(".snd")) { muted = !muted; setSound(); }
    else if (e.target.closest(".del")) {
      if (!confirm(T.video_del)) return;
      await post("/video/" + id + "/delete/"); r.remove();
    } else if (e.target.closest("a")) return;
    else if (v) v.paused ? v.play().catch(() => {}) : v.pause();
  });

  // ---------- Izohlar ----------
  const cs = document.createElement("div");
  cs.id = "cs"; cs.hidden = true;
  cs.innerHTML = '<div class="cpanel"><header><b></b><button class="ico" type="button"><svg class="i"><use href="#i-x"/></svg></button></header>' +
    '<div class="clist"></div><form class="cform"><input maxlength="300" autocomplete="off"><button class="send"><svg class="i"><use href="#i-send"/></svg></button></form></div>';
  document.body.appendChild(cs);
  cs.querySelector("header b").textContent = T.comments;
  cs.querySelector("input").placeholder = T.comment_add;
  const list = cs.querySelector(".clist"); let curId = null, curReel = null;
  const render = (j) => {
    list.innerHTML = "";
    if (!j.items.length) { const p = document.createElement("p"); p.className = "nores"; p.textContent = T.no_comments; list.appendChild(p); }
    j.items.forEach((c) => {
      const d = document.createElement("div"); d.className = "cmt";
      d.innerHTML = '<span class="av"><img alt=""></span><div><b></b><p></p></div>';
      d.querySelector("img").src = UC.avatar(c.id); d.querySelector("b").textContent = "@" + c.user; d.querySelector("p").textContent = c.text;
      list.appendChild(d);
    });
    if (curReel) curReel.querySelector(".cm span").textContent = j.count;
  };
  async function openComments(id, reel) {
    curId = id; curReel = reel; cs.hidden = false; list.innerHTML = "";
    render(await (await fetch("/video/" + id + "/comments/")).json());
  }
  cs.querySelector("header button").onclick = () => (cs.hidden = true);
  cs.addEventListener("click", (e) => { if (e.target === cs) cs.hidden = true; });
  cs.querySelector("form").onsubmit = async (e) => {
    e.preventDefault(); const i = cs.querySelector("input"), t = i.value.trim(); if (!t) return; i.value = "";
    const fd = new FormData(); fd.append("text", t);
    render(await (await post("/video/" + curId + "/comments/", fd)).json());
  };

  // ---------- Video joylash ----------
  const file = document.createElement("input");
  file.type = "file"; file.accept = "video/*,image/*"; file.hidden = true; document.body.appendChild(file);
  document.getElementById("addvideo").onclick = () => file.click();
  const sheet = document.createElement("div");
  sheet.id = "vs"; sheet.hidden = true;
  sheet.innerHTML = '<div class="spanel"><div class="spv"></div><input id="vcap" maxlength="200"><div class="srow"><button type="button" class="btn ghost" id="vcancel"></button><button type="button" class="btn" id="vshare"></button></div></div>';
  document.body.appendChild(sheet);
  sheet.querySelector("#vcap").placeholder = T.video_ph;
  sheet.querySelector("#vcancel").textContent = T.cancel; sheet.querySelector("#vshare").textContent = T.share;
  let pending = null;
  const closeSheet = () => { sheet.hidden = true; sheet.querySelector(".spv").innerHTML = ""; pending = null; };
  sheet.querySelector("#vcancel").onclick = closeSheet;
  const len = (f) => new Promise((res) => {
    const v = document.createElement("video"); v.preload = "metadata";
    v.onloadedmetadata = () => res(v.duration); v.onerror = () => res(0); v.src = URL.createObjectURL(f);
  });
  file.onchange = async () => {
    const f = file.files[0]; file.value = ""; if (!f) return;
    if (f.size > 40 * 1024 * 1024) return alert(T.video_big);
    const isImg = f.type.startsWith("image/");
    if (!isImg && (await len(f)) > 91) return alert(T.video_long);
    pending = f;
    const v = document.createElement(isImg ? "img" : "video"); v.src = URL.createObjectURL(f); v.muted = true; v.loop = true; v.autoplay = true; v.playsInline = true; v.controls = true;
    const pv = sheet.querySelector(".spv"); pv.innerHTML = ""; pv.appendChild(v);
    sheet.querySelector("#vcap").value = ""; sheet.hidden = false;
  };
  sheet.querySelector("#vshare").onclick = async () => {
    if (!pending) return;
    const b = sheet.querySelector("#vshare"); b.disabled = true; b.textContent = T.uploading;
    const fd = new FormData(); fd.append("video", pending, pending.name || "video.mp4"); fd.append("caption", sheet.querySelector("#vcap").value.trim());
    const r = await post("/video/upload/", fd);
    b.disabled = false; b.textContent = T.share;
    if (!r.ok) return alert(T.video_err);
    location.href = "/videos/";
  };
})();

// obuna va #hashtaglar
document.addEventListener("click", async (e) => {
  const b = e.target.closest(".fbtn"); if (!b) return;
  e.stopPropagation();
  const c = document.cookie.match(/csrftoken=([^;]+)/);
  const r = await fetch("/u-follow/" + encodeURIComponent(b.dataset.u) + "/", { method: "POST", headers: { "X-CSRFToken": c ? c[1] : window.CSRF, "X-Requested-With": "fetch" } });
  if (!r.ok) return;
  const d = await r.json();
  document.querySelectorAll('.fbtn[data-u="' + b.dataset.u + '"]').forEach((x) => (x.textContent = d.on ? "✓ Obuna" : "Obuna bo‘lish"));
}, true);
document.querySelectorAll(".rinfo p").forEach((p) => {
  const parts = p.textContent.split(/(#[\p{L}\p{N}_]+)/u);
  p.textContent = "";
  parts.forEach((s, i) => {
    if (!(i % 2)) return p.append(s);
    const a = document.createElement("a"); a.textContent = s; a.href = "/videos/?tag=" + encodeURIComponent(s.slice(1)); a.className = "tag"; p.append(a);
  });
});
