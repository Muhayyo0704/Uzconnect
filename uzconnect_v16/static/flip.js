/* Videoni chapdan o'ngga aylantirish: tanlov shu qurilmada saqlanadi */
(function () {
  const b = document.createElement("button"), root = document.documentElement;
  b.type = "button"; b.className = "flipbtn"; b.textContent = "↔"; b.title = "Videoni aylantirish";
  try { root.classList.toggle("flip", localStorage.getItem("flip") === "1"); } catch (e) {}
  b.onclick = () => { const on = root.classList.toggle("flip"); try { localStorage.setItem("flip", on ? "1" : "0"); } catch (e) {} };
  const check = () => {
    if (document.body.classList.contains("livepage")) return;
    const host = document.querySelector("dialog.cap[open], #sv:not([hidden])") || document.body;
    const has = !!host.querySelector("video");
    if (has && b.parentNode !== host) host.appendChild(b); else if (!has) b.remove();
  };
  new MutationObserver(check).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "open"] });
  check();
})();
