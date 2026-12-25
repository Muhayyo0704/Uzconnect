/* UzConnect effektlari: kamera canvas orqali o'tadi, tomoshabin ham effektni ko'radi. */
window.UCFX = async function (cam, opt = {}) {
  const v = document.createElement("video"), c = document.createElement("canvas"), x = c.getContext("2d");
  v.muted = true; v.playsInline = true; v.srcObject = cam;
  v.style.cssText = "position:fixed;width:2px;height:2px;opacity:.01;pointer-events:none"; document.body.appendChild(v); // iPhone sahifadan tashqaridagi videoni to‘xtatadi
  await v.play();
  v.onpause = () => v.play().catch(() => {});
  let cur = 0, mirror = localStorage.getItem("mirror3") === "1", beauty = false, mask = "", face = null, finder = null, last = 0;
  const small = document.createElement("canvas"), sx = small.getContext("2d");
  async function loadFinder() {
    const base = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";
    const m = await import(base + "/vision_bundle.mjs");
    finder = await m.FaceLandmarker.createFromOptions(await m.FilesetResolver.forVisionTasks(base + "/wasm"), {
      baseOptions: { modelAssetPath: "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task" }, runningMode: "VIDEO" });
  }
  function drawMask() {
    if (!mask || !finder || !face) return;
    const p = (i) => [face[i].x * c.width, face[i].y * c.height];
    const [ax, ay] = p(33), [bx, by] = p(263), w = Math.hypot(bx - ax, by - ay);
    let ang = Math.atan2(by - ay, bx - ax); if (Math.abs(ang) > Math.PI / 2) ang += Math.PI;
    const put = (ch, i, size, dy) => { const [px, py] = p(i); x.save(); x.translate(px, py); x.rotate(ang); x.font = w * size + "px sans-serif"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText(ch, 0, w * dy); x.restore(); };
    if (mask === "Toj") put("👑", 10, 1.3, -0.55);
    if (mask === "Gullar") [[10, -0.3], [67, -0.2], [297, -0.2]].forEach(([i, dy]) => put("🌸", i, 0.55, dy));
    if (mask === "Ko‘zoynak") put("🕶️", 168, 1.6, 0.1);
  }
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
    ["Neon", () => tint("color-dodge", "rgba(90,40,200,.35)")],
    ["Yulduzlar", () => {
      x.fillStyle = "#fff"; x.font = c.width / 18 + "px sans-serif";
      for (let i = 0; i < 14; i++) x.fillText("✦", (i * 137) % c.width, (i * 211 + Date.now() / 12) % c.height);
    }],
    ["Samarqand", () => tint("soft-light", "#00c2a8")],
    ["Shafaq", () => { const g = x.createLinearGradient(0, 0, 0, c.height); g.addColorStop(0, "#ff5a2c"); g.addColorStop(1, "#7a3cff"); tint("soft-light", g); }],
    ["Yuraklar", () => { x.font = c.width / 14 + "px sans-serif"; for (let i = 0; i < 12; i++) x.fillText("💙", (i * 173) % c.width, c.height - ((i * 191 + Date.now() / 9) % c.height)); }],
    ["UzConnect", () => ["#00bfff", "#ff5a2c", "#27ad2b", "#ffffff"].forEach((col, i) => {
      x.strokeStyle = col; x.lineWidth = 8; x.strokeRect(6 + i * 8, 6 + i * 8, c.width - 12 - i * 16, c.height - 12 - i * 16); })]
  ];
  function draw() {
    if (!v.videoWidth) return;
    const W = opt.tall ? 720 : v.videoWidth, H = opt.tall ? 1280 : v.videoHeight;
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const k = Math.max(W / v.videoWidth, H / v.videoHeight), dw = v.videoWidth * k, dh = v.videoHeight * k, dx = (W - dw) / 2, dy = (H - dh) / 2;
    x.globalCompositeOperation = "source-over";
    x.save(); if (mirror) { x.translate(c.width, 0); x.scale(-1, 1); } x.drawImage(v, dx, dy, dw, dh);
    if (beauty) { // silliqlash: kichraytirib-kattalashtirilgan qatlam va yengil yorug'lik
      small.width = c.width / 3; small.height = c.height / 3; sx.drawImage(v, dx / 3, dy / 3, dw / 3, dh / 3);
      x.globalAlpha = 0.45; x.drawImage(small, 0, 0, c.width, c.height);
      x.globalAlpha = 0.18; x.globalCompositeOperation = "screen"; x.drawImage(small, 0, 0, c.width, c.height); x.globalAlpha = 1;
    }
    x.restore(); x.globalCompositeOperation = "source-over";
    if (finder && (mask || UCFace.active())) {
      if (performance.now() - last > 40) { last = performance.now(); const n = finder.detectForVideo(c, last).faceLandmarks[0] || null;
        face = n && face ? n.map((p, i) => ({ x: (p.x * 2 + face[i].x) / 3, y: (p.y * 2 + face[i].y) / 3 })) : n; }
      if (face && UCFace.active()) UCFace.draw(x, c, face);
    }
    list[cur][1](); x.globalCompositeOperation = "source-over"; drawMask();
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
  const extra = document.createElement("div"); extra.className = "fxbar";
  const chip = (text, on, fn) => { const b = document.createElement("button"); b.type = "button"; b.textContent = text; b.className = on ? "on" : ""; b.onclick = () => fn(b); extra.appendChild(b); };
  chip("Ko‘zgu", mirror, (b) => { mirror = !mirror; localStorage.setItem("mirror3", mirror ? "1" : "0"); b.classList.toggle("on", mirror); });
  ["Toj", "Gullar", "Ko‘zoynak"].forEach((n) => chip(n, false, async (b) => {
    mask = mask === n ? "" : n; [...extra.children].slice(1).forEach((k) => k.classList.toggle("on", k.textContent === mask));
    if (mask && !finder) { try { await loadFinder(); } catch (e) { alert("Yuz effekti yuklanmadi. Internetni tekshiring."); } }
  }));
  let loading = false;
  const need = async () => { if (finder || loading) return; loading = true; try { await loadFinder(); } catch (e) { alert("Yuz effekti yuklanmadi. Internetni tekshiring."); } loading = false; };
  document.querySelector(".lbottom").prepend(...UCFace.bar(need), bar, extra);
  return {
    stream: new MediaStream([...c.captureStream(30).getVideoTracks(), ...cam.getAudioTracks()]),
    async flip(facing) {
      const n = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } });
      window.camFacing = facing;
      cam.getVideoTracks().forEach((t) => { t.stop(); cam.removeTrack(t); });
      cam.addTrack(n.getVideoTracks()[0]); v.srcObject = cam; await v.play();
      mirror = facing === "user" && localStorage.getItem("mirror3") === "1"; extra.firstChild.classList.toggle("on", mirror);
    },
    stop: () => cam.getTracks().forEach((t) => t.stop())
  };
};
