/* UzConnect effektlari: kamera canvas orqali o'tadi, tomoshabin ham effektni ko'radi. */
window.UCFX = async function (cam) {
  const v = document.createElement("video"), c = document.createElement("canvas"), x = c.getContext("2d");
  v.muted = true; v.playsInline = true; v.srcObject = cam; await v.play();
  let cur = 0;
  const tint = (mode, color) => { x.globalCompositeOperation = mode; x.fillStyle = color; x.fillRect(0, 0, c.width, c.height); };
  const list = [
    ["Asl", () => {}],
    ["Registon", () => tint("soft-light", "#ffb020")],
    ["Moviy", () => tint("soft-light", "#0077ff")],
    ["Bahor", () => tint("soft-light", "#ff5fa2")],
    ["Oq-qora", () => tint("saturation", "#808080")],
    ["Yulduzlar", () => {
      x.fillStyle = "#fff"; x.font = c.width / 18 + "px sans-serif";
      for (let i = 0; i < 14; i++) x.fillText("✦", (i * 137) % c.width, (i * 211 + Date.now() / 12) % c.height);
    }],
    ["UzConnect", () => ["#00bfff", "#ff5a2c", "#27ad2b", "#ffffff"].forEach((col, i) => {
      x.strokeStyle = col; x.lineWidth = 8; x.strokeRect(6 + i * 8, 6 + i * 8, c.width - 12 - i * 16, c.height - 12 - i * 16); })]
  ];
  function draw() {
    if (!v.videoWidth) return;
    if (c.width !== v.videoWidth || c.height !== v.videoHeight) { c.width = v.videoWidth; c.height = v.videoHeight; }
    x.globalCompositeOperation = "source-over"; x.drawImage(v, 0, 0); list[cur][1]();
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
  document.querySelector(".lbottom").prepend(bar);
  return {
    stream: new MediaStream([...c.captureStream(30).getVideoTracks(), ...cam.getAudioTracks()]),
    async flip(facing) {
      const n = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing } });
      cam.getVideoTracks().forEach((t) => { t.stop(); cam.removeTrack(t); });
      cam.addTrack(n.getVideoTracks()[0]); v.srcObject = cam; await v.play();
    },
    stop: () => cam.getTracks().forEach((t) => t.stop())
  };
};
