/* Guruh a'zolari: qo'shish, admin tayinlash, chiqarish, guruhdan chiqish */
(function () {
  const $ = (id) => document.getElementById(id);
  const dlg = $("gdlg"), list = $("glist"), err = $("gerr"), form = $("gadd"), leave = $("gleave");
  if (!dlg || !window.ROOM) return;
  const base = "/r/" + ROOM + "/members/";
  const post = (url, body) => fetch(url, { method: "POST", headers: { "X-CSRFToken": CSRF }, body });
  const showErr = (t) => { err.textContent = t; err.hidden = !t; };

  const btn = (label, act, uid, danger) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "btn ghost sm" + (danger ? " danger" : "");
    b.textContent = label; b.dataset.act = act; b.dataset.uid = uid;
    return b;
  };
  const render = (d) => {
    $("gcount").textContent = d.count;
    form.hidden = !d.manage;
    leave.hidden = d.owner;
    leave.dataset.uid = d.me;
    list.replaceChildren();
    d.members.forEach((m) => {
      const li = document.createElement("li");
      const a = document.createElement("a"); a.className = "who2"; a.href = "/u/" + encodeURIComponent(m.name) + "/";
      const av = document.createElement("span"); av.className = "av";
      const img = document.createElement("img"); img.src = "/avatar/" + m.id + "/"; img.alt = ""; av.append(img);
      const b = document.createElement("b"); b.textContent = "@" + m.name;
      a.append(av, b);
      if (m.owner || m.admin) {
        const tag = document.createElement("em"); tag.className = "role" + (m.owner ? " own" : "");
        tag.textContent = m.owner ? T.owner : T.admin; a.append(tag);
      }
      const acts = document.createElement("div"); acts.className = "gacts";
      if (d.manage && !m.owner && m.id !== d.me && (d.owner || !m.admin)) {
        acts.append(m.admin ? btn(T.remove_admin, "unadmin", m.id) : btn(T.make_admin, "admin", m.id));
        acts.append(btn(T.remove, "remove", m.id, true));
      }
      li.append(a, acts); list.append(li);
    });
  };
  const load = async () => {
    const r = await fetch(base);
    if (r.ok) render(await r.json());
  };
  const act = async (uid, a) => {
    showErr("");
    const r = await post(base + uid + "/" + a + "/");
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return showErr(T.error);
    if (j.left) location.href = j.url; else render(j);
  };

  $("gmem").onclick = () => { showErr(""); dlg.showModal(); load(); };
  dlg.addEventListener("click", (e) => {
    if (e.target === dlg || e.target.closest("[data-close]")) return dlg.close();
    const b = e.target.closest("[data-act]"); if (!b) return;
    if (b.dataset.act === "remove" && !confirm(T.remove_q)) return;
    act(b.dataset.uid, b.dataset.act);
  });
  leave.onclick = () => { if (confirm(T.leave_q)) act(leave.dataset.uid, "leave"); };
  form.addEventListener("submit", async (e) => {
    e.preventDefault(); showErr("");
    const fd = new FormData(form);
    const r = await post(base + "add/", fd);
    if (r.ok) { form.reset(); render(await r.json()); }
    else showErr(r.status === 404 ? T.not_found : T.error);
  });
})();
