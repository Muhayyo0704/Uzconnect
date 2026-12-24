/* Do'stlar: qo'shish/olib tashlash va telefon kontaktlaridan topish */
(function () {
  const $ = (id) => document.getElementById(id);
  const post = (url, body, json) => fetch(url, { method: "POST", headers: Object.assign({ "X-CSRFToken": CSRF }, json ? { "Content-Type": "application/json" } : {}), body });
  const toggle = async (u) => {
    const r = await post("/friend/" + encodeURIComponent(u) + "/toggle/");
    return r.ok ? r.json() : null;
  };
  const dm = async (u) => {
    const r = await post("/dm/" + encodeURIComponent(u) + "/");
    if (r.ok) location.href = (await r.json()).url;
  };

  // Profil sahifasidagi tugma
  const pfr = $("pfr");
  if (pfr) pfr.onclick = async () => {
    pfr.disabled = true;
    const j = await toggle(pfr.dataset.u);
    pfr.disabled = false;
    if (!j) return;
    pfr.classList.toggle("on", j.friend);
    pfr.setAttribute("aria-pressed", String(j.friend));
    pfr.querySelector("span").textContent = j.friend ? T.is_friend : T.add_friend;
    const n = document.querySelectorAll(".pstats b")[1]; if (n) n.textContent = j.count;
  };

  // Do'stlar sahifasi: ro'yxatdagi tugmalar
  document.addEventListener("click", async (e) => {
    const d = e.target.closest("[data-dm]"); if (d) return dm(d.dataset.dm);
    const f = e.target.closest("[data-fr]"); if (!f) return;
    f.disabled = true;
    const j = await toggle(f.dataset.fr);
    f.disabled = false;
    if (j) { f.textContent = j.friend ? T.is_friend : T.add_friend; f.classList.toggle("on", j.friend); }
  });

  const res = $("cres"), stat = $("cstat");
  if (!res) return;
  const avatar = (id) => "/avatar/" + id + "/";
  const render = (users) => {
    res.replaceChildren();
    stat.textContent = users.length ? T.contacts_found.replace("{n}", users.length) : T.contacts_none;
    users.forEach((u) => {
      const li = document.createElement("li");
      const a = document.createElement("a"); a.className = "who2"; a.href = "/u/" + encodeURIComponent(u.name) + "/";
      const av = document.createElement("span"); av.className = "av";
      const img = document.createElement("img"); img.src = avatar(u.id); img.alt = ""; av.append(img);
      const b = document.createElement("b"); b.textContent = "@" + u.name;
      a.append(av, b);
      const btn = document.createElement("button"); btn.className = "btn ghost sm" + (u.friend ? " on" : "");
      btn.dataset.fr = u.name; btn.textContent = u.friend ? T.is_friend : T.add_friend;
      li.append(a, btn); res.append(li);
    });
  };
  const match = async (phones) => {
    if (!phones.length) return;
    stat.textContent = "…";
    const r = await post("/contacts/match/", JSON.stringify({ phones }), true);
    if (!r.ok) { stat.textContent = T.error; return; }
    render((await r.json()).users);
  };

  // Android Chrome: tizimning kontakt tanlash oynasi
  const sync = $("csync");
  if ("contacts" in navigator && "select" in navigator.contacts) {
    sync.hidden = false;
    sync.onclick = async () => {
      try {
        const list = await navigator.contacts.select(["tel"], { multiple: true });
        match(list.flatMap((c) => c.tel || []));
      } catch (err) {}
    };
  }
  $("cform").addEventListener("submit", (e) => {
    e.preventDefault();
    match($("cphones").value.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean));
  });
})();
