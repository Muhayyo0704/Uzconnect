(function () {
  const $ = (id) => document.getElementById(id);
  const CSRF = window.CSRF || "";
  const toast = $("toast");
  const note = (t) => { if (!toast) return; toast.textContent = t; toast.hidden = false; setTimeout(() => (toast.hidden = true), 1800); };
  const save = async (key, value) => {
    const r = await fetch("/settings/save/", { method: "POST", headers: { "X-CSRFToken": CSRF, "Content-Type": "application/json" }, body: JSON.stringify({ key, value }) });
    note(r.ok ? "Saqlandi" : "Xato");
  };
  document.querySelectorAll(".seg").forEach((seg) => seg.addEventListener("click", async (e) => {
    const b = e.target.closest("button"); if (!b) return;
    await save(seg.dataset.key, b.dataset.v);
    location.reload();
  }));
  document.querySelectorAll('input[type="checkbox"][data-key]').forEach((c) => c.addEventListener("change", () => save(c.dataset.key, c.checked)));
  let bt;
  if ($("bio")) $("bio").addEventListener("input", (e) => { clearTimeout(bt); bt = setTimeout(() => save("bio", e.target.value), 500); });
  let pt; if ($("phone")) $("phone").addEventListener("change", (e) => { clearTimeout(pt); pt = setTimeout(() => save("phone", e.target.value), 300); });
  if ($("avpick") && $("avfile")) {
    $("avpick").onclick = () => $("avfile").click();
    $("avfile").onchange = async () => {
      const f = $("avfile").files[0]; if (!f) return;
      const fd = new FormData(); fd.append("avatar", f);
      const r = await fetch("/settings/avatar/", { method: "POST", headers: { "X-CSRFToken": CSRF }, body: fd });
      if (r.ok) { note("Rasm yangilandi"); location.reload(); }
    };
  }
  if ($("avdel")) $("avdel").onclick = async () => {
    const r = await fetch("/settings/avatar/delete/", { method: "POST", headers: { "X-CSRFToken": CSRF } });
    if (r.ok) { note("O‘chirildi"); location.reload(); }
  };
})();
