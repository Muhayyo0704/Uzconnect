(function () {
  const $ = (s) => document.querySelector(s);
  const CSRF = window.CSRF || "";
  const ME = window.ME || { id: "", username: "" };
  const ring = $("#stories"), addBtn = $("#addstory");
  const post = (url, body) => fetch(url, { method: "POST", headers: { "X-CSRFToken": CSRF }, body });
  let groups = [];

  const file = document.createElement("input");
  file.type = "file"; file.accept = "image/*,video/*"; file.hidden = true;
  document.body.appendChild(file);
  if (addBtn) addBtn.onclick = () => file.click();

  async function load() {
    if (!ring) return;
    const r = await fetch("/stories/");
    if (!r.ok) return;
    groups = (await r.json()).groups || [];
    render();
  }

  function render() {
    ring.innerHTML = "";
    groups.forEach((g, idx) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "st " + (g.unseen ? "new" : "seen");
      b.innerHTML = `<span class="ring"><img class="av sm" src="/avatar/${g.id}/" alt=""></span><small>${g.me ? "Siz" : g.name}</small>`;
      b.onclick = () => openViewer(idx);
      ring.appendChild(b);
    });
  }

  const sv = document.createElement("div");
  sv.id = "sv"; sv.hidden = true;
  sv.innerHTML = `
    <div class="sbars"></div>
    <div class="shead"><img class="av sm" alt=""><b class="sname"></b><button class="pill" id="sx">Yopish</button></div>
    <div class="smedia"></div>
    <div class="sfoot"><div class="sviewers"></div><div class="sactions"></div></div>
  `;
  document.body.appendChild(sv);

  let gi = 0, ii = 0;
  function openViewer(i) { gi = i; ii = 0; sv.hidden = false; show(); }
  function show() {
    const g = groups[gi]; if (!g || !g.items.length) return (sv.hidden = true);
    const it = g.items[ii];
    sv.querySelector(".sbars").innerHTML = g.items.map((_, k) => `<i><b style="width:${k <= ii ? 100 : 0}%"></b></i>`).join("");
    sv.querySelector(".shead img").src = `/avatar/${g.id}/`;
    sv.querySelector(".sname").textContent = g.me ? "Sizning Story" : "@" + g.name;
    const media = sv.querySelector(".smedia");
    media.innerHTML = "";
    if (it.kind === "video") {
      const v = document.createElement("video");
      v.className = "fx-" + (it.effect || "clear");
      v.src = `/story/${it.id}/media/`;
      v.controls = true; v.playsInline = true; v.autoplay = true; v.muted = false;
      v.onended = next;
      media.appendChild(v);
    } else {
      const img = document.createElement("img");
      img.className = "fx-" + (it.effect || "clear");
      img.src = `/story/${it.id}/media/`;
      media.appendChild(img);
    }
    const viewersEl = sv.querySelector(".sviewers");
    const actionsEl = sv.querySelector(".sactions");
    actionsEl.innerHTML = "";
    if (g.me) {
      const list = (it.viewers || []).map((u) => "@" + u).join(", ") || "Hali hech kim ko‘rmadi";
      viewersEl.textContent = `👁 ${it.views} ta ko‘rgan: ${list}`;
      const del = document.createElement("button");
      del.className = "btn danger sm"; del.textContent = "O‘chirish";
      del.onclick = async () => { await post(`/story/${it.id}/delete/`); sv.hidden = true; load(); };
      actionsEl.appendChild(del);
    } else {
      viewersEl.textContent = it.caption || "";
      if (!it.seen) { it.seen = true; post(`/story/${it.id}/seen/`); }
    }
    const nxt = document.createElement("button");
    nxt.className = "btn sm"; nxt.textContent = "Keyingisi →"; nxt.onclick = next;
    actionsEl.appendChild(nxt);
  }
  function next() {
    const g = groups[gi];
    if (ii < g.items.length - 1) { ii++; show(); }
    else if (gi < groups.length - 1) { gi++; ii = 0; show(); }
    else sv.hidden = true;
  }
  sv.querySelector("#sx").onclick = () => (sv.hidden = true);

  file.addEventListener("change", async () => {
    const f = file.files[0]; file.value = ""; if (!f) return;
    const cap = prompt("Izoh (ixtiyoriy):") || "";
    const vis = confirm("OK = Faqat do‘stlar ko‘rsin | Bekor = Butun dunyo ko‘rsin") ? "friends" : "public";
    const fd = new FormData();
    fd.append("media", f, f.name);
    fd.append("caption", cap);
    fd.append("visibility", vis);
    fd.append("effect", "beauty");
    const r = await post("/story/upload/", fd);
    if (r.ok) load();
  });
  load();
})();
