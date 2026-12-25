/* Videoni chapdan o'ngga aylantirish: tanlov shu qurilmada saqlanadi */
(function () {
  const b = document.createElement("button"), root = document.documentElement;
  b.type = "button"; b.className = "flipbtn"; b.textContent = "↔"; b.title = "Videoni aylantirish";
  try { root.classList.toggle("flip", localStorage.getItem("flip2") === "1"); } catch (e) {}
  b.onclick = () => { const on = root.classList.toggle("flip"); try { localStorage.setItem("flip2", on ? "1" : "0"); } catch (e) {} };
  const check = () => {
    if (document.body.classList.contains("livepage")) return b.remove();
    const host = document.querySelector("dialog.cap[open], #sv:not([hidden])") || document.body;
    const has = !!host.querySelector("video");
    if (has && b.parentNode !== host) host.appendChild(b); else if (!has) b.remove();
  };
  new MutationObserver(check).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "open"] });
  check();
})();

setInterval(() => {
  document.querySelectorAll("#cl, .gc figure[data-id=me] video, .cap video, #live.hostmode #v, .studio #v").forEach((v) => {
    const s = v.srcObject, t = s && s.getVideoTracks && s.getVideoTracks()[0];
    const facing = (t && t.getSettings().facingMode) || window.camFacing;
    let baked = false; try { baked = !!v.closest(".studio") && localStorage.getItem("mirror2") === "1"; } catch (e) {}
    v.classList.toggle("selfie", !!t && facing !== "environment" && !baked);
  });
}, 300);
