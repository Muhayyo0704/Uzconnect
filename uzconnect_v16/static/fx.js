/* UzConnect effektlari: kamera canvas orqali o'tadi, tomoshabin ham effektni ko'radi. */
window.UCFX = async function (cam, opt = {}) {
  const v = document.createElement("video"), c = document.createElement("canvas"), x = c.getContext("2d");
  v.muted = true; v.playsInline = true; v.srcObject = cam;
  v.style.cssText = "position:fixed;width:2px;height:2px;opacity:.01;pointer-events:none"; document.body.appendChild(v); // iPhone sahifadan tashqaridagi videoni to‘xtatadi
  await v.play();
  v.onpause = () => v.play().catch(() => {});
  let cur = 0, mirror = localStorage.getItem("mirror3") === "1";
  const tint = (mode, color) => { x.globalCompositeOperation = mode; x.fillStyle = color; x.fillRect(0, 0, c.width, c.height); };
  const list = [
    ["Asl", () => {}],
    ["Registon", () => tint("soft-light", "#ffb020")],
    ["Moviy", () => tint("soft-light", "#0077ff")],
    ["Bahor", () => tint("soft-light", "#ff5fa2")],
    ["Oq-qora", () => tint("saturation", "#808080")],
    ["Oltin", () => tint("overlay", "rgba(255,190,70,.35)")],
    ["Kino", () => { tint("soft-light", "#006d77"); tint("multiply", "#ffe8d0"); }],
    ["Porloq", () => tint("screen", "rgba(255,220,235,.18)")],
    ["Neon", () => tint("color-dodge", "rgba(90,40,200,.35)")]
  ];
  function draw() {
    if (!v.videoWidth) return;
    const W = opt.tall ? 720 : v.videoWidth, H = opt.tall ? 1280 : v.videoHeight;
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const k = Math.max(W / v.videoWidth, H / v.videoHeight), dw = v.videoWidth * k, dh = v.videoHeight * k, dx = (W - dw) / 2, dy = (H - dh) / 2;
    x.globalCompositeOperation = "source-over";
    x.save(); if (mirror) { x.translate(c.width, 0); x.scale(-1, 1); } x.drawImage(v, dx, dy, dw, dh);
    x.restore(); x.globalCompositeOperation = "source-over";
    list[cur][1](); x.globalCompositeOperation = "source-over";
  }
  draw();
  const timer = new Worker(URL.createObjectURL(new Blob(["setInterval(()=>postMessage(0),33)"])));
  timer.onmessage = draw;
  const bar = document.createElement("div"); bar.className = "fxbar";
  list.forEach(([name], i) => {
    const b = document.createElement("button"); b.type = "button"; b.textContent = name; if (!i) b.className = "on";
    b.onclick = () => { cur = i; [...bar.children].forEach((k) => k.classList.toggle("on", k === b)); };
    bar.appendChild(b);
  });
  bar.hidden = true;
  const toggle = document.createElement("button"); toggle.type = "button"; toggle.className = "fxtoggle"; toggle.textContent = "✨ Effekt";
  toggle.onclick = () => { bar.hidden = !bar.hidden; };
  bar.addEventListener("click", (e) => { if (e.target !== bar) bar.hidden = true; });
  document.querySelector(".lbottom").prepend(toggle, bar);
  return {
    stream: new MediaStream([...c.captureStream(30).getVideoTracks(), ...cam.getAudioTracks()]),
    async flip(facing) {
      const n = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } });
      window.camFacing = facing;
      cam.getVideoTracks().forEach((t) => { t.stop(); cam.removeTrack(t); });
      cam.addTrack(n.getVideoTracks()[0]); v.srcObject = cam; await v.play();
      mirror = facing === "user" && localStorage.getItem("mirror3") === "1";
    },
    stop: () => cam.getTracks().forEach((t) => t.stop())
  };
};
