/* Sozlamalar: har bir o'zgarish darhol saqlanadi */
(function () {
  const $ = (id) => document.getElementById(id);
  const toast = $("toast");
  const post = (url, body, json) => fetch(url, { method: "POST", headers: Object.assign({ "X-CSRFToken": CSRF }, json ? { "Content-Type": "application/json" } : {}), body });
  let tt;
  const note = (t) => { toast.textContent = t; toast.hidden = false; clearTimeout(tt); tt = setTimeout(() => (toast.hidden = true), 1800); };
  const save = async (key, value) => {
    const r = await post("/settings/save/", JSON.stringify({ key, value }), true);
    if (r.ok) note(T.saved); else note(T.error);
    return r.ok;
  };

  document.querySelectorAll(".seg").forEach((seg) => seg.addEventListener("click", async (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (!(await save(seg.dataset.key, b.dataset.v))) return;
    seg.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
    if (seg.dataset.reload) setTimeout(() => location.reload(), 250);
  }));
  document.querySelectorAll('input[type="checkbox"][data-key]').forEach((c) =>
    c.addEventListener("change", () => save(c.dataset.key, c.checked)));
  let bt; $("bio").addEventListener("input", (e) => { clearTimeout(bt); bt = setTimeout(() => save("bio", e.target.value), 600); });
  const ph = $("phone");
  if (ph) ph.addEventListener("change", async () => {
    const r = await post("/settings/save/", JSON.stringify({ key: "phone", value: ph.value }), true);
    const j = await r.json().catch(() => ({}));
    if (r.ok) { ph.value = j.value ? "+" + j.value : ""; ph.removeAttribute("aria-invalid"); note(T.saved); }
    else { ph.setAttribute("aria-invalid", "true"); note(T[j.error] || T.error); }
  });

  $("pushbtn").onclick = async () => {
    try {
      if ((await Notification.requestPermission()) !== "granted") return note("Brauzerda ruxsat berilmadi");
      const reg = await navigator.serviceWorker.ready, k = (await (await fetch("/push/key/")).json()).key;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: Uint8Array.from(atob(k.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)) });
      note((await post("/push/subscribe/", JSON.stringify(sub), true)).ok ? "Bildirishnoma yoqildi" : T.error);
    } catch (e) { note("Bu brauzer qo‘llamaydi (iPhone’da avval bosh ekranga qo‘shing)"); }
  };

  // Profil rasmi
  const file = $("avfile"), bust = () => {
    const t = "?t=" + Date.now();
    document.querySelectorAll('img[src^="/avatar/' + ME.id + '/"]').forEach((i) => (i.src = "/avatar/" + ME.id + "/" + t));
  };
  $("avpick").onclick = () => file.click();
  file.addEventListener("change", async () => {
    const f = file.files[0]; file.value = ""; if (!f) return;
    let blob = f;
    try {
      const bmp = await createImageBitmap(f, { imageOrientation: "from-image" });
      const s = 512 / Math.min(bmp.width, bmp.height), w = bmp.width * s, h = bmp.height * s;
      const c = document.createElement("canvas"); c.width = c.height = 512;
      c.getContext("2d").drawImage(bmp, (512 - w) / 2, (512 - h) / 2, w, h);   // o'rtasidan kvadrat qirqish
      blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.88));
    } catch (e) {}
    if (blob.size > 1536 * 1024) return note(T.photo_big);
    const fd = new FormData(); fd.append("avatar", blob, "me.jpg");
    const r = await post("/settings/avatar/", fd);
    if (r.ok) { bust(); $("avdel").hidden = false; note(T.saved); } else note(T.error);
  });
  $("avdel").onclick = async () => {
    const r = await post("/settings/avatar/delete/");
    if (r.ok) { bust(); $("avdel").hidden = true; note(T.saved); }
  };
})();

document.querySelectorAll(".sgrid.tg h3").forEach((h) => (h.onclick = () => h.parentElement.classList.toggle("open")));
