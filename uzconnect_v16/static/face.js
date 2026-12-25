/* UzConnect Go'zallik: yuz nuqtalari bo'yicha teri, lab, ko'z, soqol */
(function () {
  const L = (s) => s.split(" ").map(Number);
  const OVAL = L("10 338 297 332 284 251 389 356 454 323 361 288 397 365 379 378 400 377 152 148 176 149 150 136 172 58 132 93 234 127 162 21 54 103 67 109");
  const LIPS = L("61 185 40 39 37 0 267 269 270 409 291 375 321 405 314 17 84 181 91 146");
  const MOUTH = L("78 191 80 81 82 13 312 311 310 415 308 324 318 402 317 14 87 178 88 95");
  const EYES = [L("33 246 161 160 159 158 157 173 133 155 154 153 145 144 163 7"), L("362 398 384 385 386 387 388 466 263 249 390 373 374 380 381 382")];
  const LIDS = [L("33 246 161 160 159 158 157 173 133"), L("362 398 384 385 386 387 388 466 263")];
  const BROWS = [L("70 63 105 66 107 55 65 52 53 46"), L("300 293 334 296 336 285 295 282 283 276")];
  const BEARD = L("132 58 172 136 150 149 176 148 152 377 400 378 379 365 397 288 361 411 426 322 393 164 167 92 206 187");
  const S = { tone: "", skin: false, lips: "", plump: false, eyes: false, blush: false, beard: "" };
  const small = document.createElement("canvas"), sx = small.getContext("2d");
  let dots = null;
  window.UCFace = {
    S, active: () => Object.values(S).some(Boolean),
    draw(x, c, f) {
      const P = (i) => [f[i].x * c.width, f[i].y * c.height];
      const W = Math.hypot(P(454)[0] - P(234)[0], P(454)[1] - P(234)[1]);
      const path = (...lists) => { x.beginPath(); lists.forEach((l) => { l.forEach((i, n) => x[n ? "lineTo" : "moveTo"](...P(i))); x.closePath(); }); };
      const paint = (lists, color, mode, alpha = 1) => { x.save(); path(...lists); x.globalCompositeOperation = mode; x.globalAlpha = alpha; x.fillStyle = color; x.fill("evenodd"); x.restore(); };
      const skin = [OVAL, ...EYES, ...BROWS, LIPS];
      if (S.skin) { // terini silliqlash: ko'z, qosh, lab tiniq qoladi
        small.width = c.width / 4; small.height = c.height / 4; sx.drawImage(c, 0, 0, small.width, small.height);
        x.save(); path(...skin); x.clip("evenodd"); x.globalAlpha = 0.5; x.drawImage(small, 0, 0, c.width, c.height); x.restore();
      }
      if (S.tone === "oq") { paint(skin, "#fff1e8", "soft-light", 0.75); paint(skin, "#fff", "screen", 0.1); }
      if (S.tone === "bugdoy") paint(skin, "#c98a4b", "soft-light", 0.7);
      if (S.tone === "toq") { paint(skin, "#6b3f24", "multiply", 0.55); paint(skin, "#8a5a38", "soft-light", 0.4); }
      if (S.blush) [50, 280].forEach((i) => { const [px, py] = P(i), r = W * 0.14, g = x.createRadialGradient(px, py, 0, px, py, r);
        g.addColorStop(0, "rgba(255,90,110,.28)"); g.addColorStop(1, "rgba(255,90,110,0)"); x.fillStyle = g; x.fillRect(px - r, py - r, r * 2, r * 2); });
      if (S.plump) { // lablarni biroz to'liqroq qilish
        const pts = LIPS.map(P), cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cy = pts.reduce((a, p) => a + p[1], 0) / pts.length;
        small.width = c.width; small.height = c.height; sx.drawImage(c, 0, 0);
        x.save(); x.translate(cx, cy); x.scale(1.06, 1.14); x.translate(-cx, -cy); path(LIPS); x.clip(); x.drawImage(small, 0, 0); x.restore();
      }
      if (S.lips) { x.save(); if (S.plump) { const a = P(0), b = P(17), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2; x.translate(mx, my); x.scale(1.06, 1.14); x.translate(-mx, -my); }
        paint([LIPS, MOUTH], S.lips, "multiply", 0.45); paint([LIPS, MOUTH], S.lips, "soft-light", 0.6); x.restore(); }
      if (S.eyes) { x.save(); x.lineCap = "round"; x.strokeStyle = "rgba(25,12,10,.8)"; x.lineWidth = Math.max(1.5, W * 0.01);
        LIDS.forEach((l) => { x.beginPath(); l.forEach((i, n) => x[n ? "lineTo" : "moveTo"](...P(i))); x.stroke(); }); x.restore();
        BROWS.forEach((b) => paint([b], "#3a241a", "multiply", 0.25)); }
      if (S.beard === "toza") paint([BEARD, LIPS], "#ffe3d2", "soft-light", 0.55);
      else if (S.beard) { // tuklar yuz bilan birga harakatlanadi
        dots = dots || Array.from({ length: 2600 }, () => [Math.random(), Math.random(), Math.random()]);
        const pts = BEARD.map(P), xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
        const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0, full = S.beard === "qalin";
        if (full) paint([BEARD, LIPS], "#2a1a12", "multiply", 0.35);
        x.save(); path(BEARD, LIPS); x.clip("evenodd"); x.strokeStyle = full ? "rgba(30,18,10,.7)" : "rgba(30,20,15,.4)"; x.lineWidth = Math.max(1, W * 0.004);
        const len = W * (full ? 0.03 : 0.008); x.beginPath();
        dots.forEach(([a, b, d]) => { const px = x0 + a * w, py = y0 + b * h; x.moveTo(px, py); x.lineTo(px + (d - 0.5) * len, py + len); });
        x.stroke(); x.restore();
      }
    },
    bar(load) {
      const box = document.createElement("div"); box.className = "fxbar beautybar";
      const G = {
        "👨 Yigitlar": { "Silliq teri": { skin: true }, "Soqolsiz toza": { skin: true, beard: "toza" }, "Yengil soqol": { beard: "yengil" }, "Qalin soqol": { beard: "qalin" }, "Imij": { skin: true, beard: "yengil", eyes: true } },
        "👩 Qizlar": { "Tabiiy": { skin: true, blush: true, lips: "#d9646e" }, "Botoks lab": { skin: true, plump: true, lips: "#d4546a" }, "Qizil lab": { skin: true, lips: "#c4122f", eyes: true }, "Kechki bo‘yoq": { skin: true, lips: "#8e1f4a", eyes: true, blush: true } },
      };
      const TONES = { "Asl rang": "", "Oq": "oq", "Bug‘doy": "bugdoy", "To‘q qora": "toq" };
      const btn = (parent, text, fn) => { const b = document.createElement("button"); b.type = "button"; b.textContent = text; b.onclick = () => fn(b); parent.appendChild(b); return b; };
      const styles = document.createElement("div"), tones = document.createElement("div"); styles.className = tones.className = "fxbar";
      const mark = (row, b) => [...row.children].forEach((k) => k.classList.toggle("on", k === b));
      const set = (o) => { Object.assign(S, { skin: false, lips: "", plump: false, eyes: false, blush: false, beard: "" }, o); if (UCFace.active()) load(); };
      const open = (name, b) => { mark(box, b); styles.innerHTML = ""; btn(styles, "O‘chirish", (s) => { set({}); mark(styles, s); });
        Object.entries(G[name]).forEach(([n, o]) => btn(styles, n, (s) => { set(o); mark(styles, s); })); };
      Object.keys(G).forEach((n) => btn(box, n, (b) => open(n, b)));
      Object.entries(TONES).forEach(([n, v]) => btn(tones, n, (b) => { S.tone = v; mark(tones, b); if (v) load(); }));
      return [box, styles, tones];
    },
  };
})();
