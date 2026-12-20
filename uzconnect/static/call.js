/* Ovozli va video qo'ng'iroq (WebRTC). Signal: /ws/notify/ orqali, faqat shaxsiy suhbatdoshlar o'rtasida */
(function () {
  if (!window.UC) return;
  const ov = document.createElement("div");
  ov.id = "call"; ov.hidden = true;
  ov.innerHTML =
    '<video id="cr" playsinline autoplay></video>' +
    '<div class="cwho"><div class="av" id="cav"></div></div>' +
    '<video id="cl" playsinline autoplay muted></video>' +
    '<div class="cinfo"><b id="cn"></b><small id="cs"></small></div>' +
    '<div class="cbar"><div id="cin" class="cgroup">' +
    '<button class="cbtn red" id="cdec" aria-label="Rad etish"><svg class="i"><use href="#i-phone"/></svg></button>' +
    '<button class="cbtn green" id="cacc" aria-label="Javob berish"><svg class="i"><use href="#i-phone"/></svg></button></div>' +
    '<div id="cact" class="cgroup">' +
    '<button class="cbtn" id="cmic" aria-label="Mikrofon"><svg class="i"><use href="#i-mic"/></svg></button>' +
    '<button class="cbtn" id="ccam" aria-label="Kamera"><svg class="i"><use href="#i-video"/></svg></button>' +
    '<button class="cbtn" id="cflip" aria-label="Kamerani almashtirish"><svg class="i"><use href="#i-flip"/></svg></button>' +
    '<button class="cbtn red" id="cend" aria-label="Tugatish"><svg class="i"><use href="#i-phone"/></svg></button></div></div>';
  document.body.appendChild(ov);
  const $ = (id) => document.getElementById(id);
  const sig = (to, data) => UC.send({ call: { to, data } });

  let pc = null, stream = null, peer = null, incoming = null, pendingIce = [], tick = null, t0 = 0, facing = "user";
  let ac = null, ringT = null;

  function ringStart() {
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      const beep = () => {
        const o = ac.createOscillator(), g = ac.createGain();
        o.frequency.value = 520; g.gain.value = 0.07; o.connect(g); g.connect(ac.destination);
        o.start(); o.stop(ac.currentTime + 0.35);
      };
      beep(); ringT = setInterval(beep, 1800);
    } catch (e) {}
  }
  const ringStop = () => { clearInterval(ringT); ringT = null; };
  const status = (t) => ($("cs").textContent = t);
  const media = (kind) => navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true },
    video: kind === "video" ? { facingMode: facing, width: { ideal: 1280 } } : false });

  function show(name, kind, inc) {
    ov.hidden = false; document.body.classList.add("noscroll");
    ov.classList.toggle("audio", kind !== "video");
    $("cn").textContent = name; $("cav").textContent = (name[0] || "?").toUpperCase();
    $("cin").hidden = !inc; $("cact").hidden = inc;
    $("ccam").hidden = $("cflip").hidden = kind !== "video";
    $("cl").hidden = kind !== "video" || inc;
  }
  function makePC() {
    pc = new RTCPeerConnection({ iceServers: ICE });
    pc.onicecandidate = (e) => e.candidate && sig(peer.id, { t: "ice", c: e.candidate });
    pc.ontrack = (e) => { $("cr").srcObject = e.streams[0]; };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "connected") {
        ringStop(); t0 = Date.now(); clearInterval(tick);
        tick = setInterval(() => {
          const s = Math.floor((Date.now() - t0) / 1000);
          status(String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0"));
        }, 500);
      } else if (pc.connectionState === "failed") end(true, "Aloqa uzildi");
    };
    stream.getTracks().forEach((t) => pc.addTrack(t, stream));
    $("cl").srcObject = stream;
  }
  async function flush() { for (const c of pendingIce) { try { await pc.addIceCandidate(c); } catch (e) {} } pendingIce = []; }

  async function start(id, name, kind) {
    if (pc || incoming) return;
    peer = { id, name, kind }; show(name, kind, false); status("Qo'ng'iroq qilinmoqda…"); ringStart();
    try { stream = await media(kind); } catch (e) { return end(false, "Kamera/mikrofonga ruxsat berilmadi"); }
    makePC();
    const offer = await pc.createOffer(); await pc.setLocalDescription(offer);
    sig(id, { t: "offer", sdp: offer.sdp, kind });
  }
  async function accept() {
    const inc = incoming; incoming = null; ringStop();
    peer = { id: inc.id, name: inc.name, kind: inc.kind }; show(inc.name, inc.kind, false); status("Ulanmoqda…");
    try { stream = await media(inc.kind); } catch (e) { sig(inc.id, { t: "reject" }); return end(false, "Kamera/mikrofonga ruxsat berilmadi"); }
    makePC();
    await pc.setRemoteDescription({ type: "offer", sdp: inc.sdp }); await flush();
    const ans = await pc.createAnswer(); await pc.setLocalDescription(ans);
    sig(inc.id, { t: "answer", sdp: ans.sdp });
  }
  function end(notify, msg) {
    ringStop(); clearInterval(tick);
    if (notify && peer) sig(peer.id, { t: "end" });
    if (stream) stream.getTracks().forEach((t) => t.stop());
    if (pc) pc.close();
    pc = stream = incoming = null; pendingIce = []; $("cr").srcObject = $("cl").srcObject = null;
    if (msg) { status(msg); setTimeout(() => { if (!pc && !incoming) { ov.hidden = true; document.body.classList.remove("noscroll"); } }, 1500); }
    else { ov.hidden = true; document.body.classList.remove("noscroll"); }
    peer = null;
  }

  UC.on(async (m) => {
    if (!m.call) return;
    const { from, name, data } = m.call;
    if (data.t === "offer") {
      if (pc || incoming) return sig(from, { t: "busy" });
      incoming = { id: from, name, kind: data.kind, sdp: data.sdp }; pendingIce = [];
      show(name, data.kind, true); status(data.kind === "video" ? "Video qo'ng'iroq…" : "Ovozli qo'ng'iroq…");
      ringStart(); navigator.vibrate && navigator.vibrate([300, 200, 300]);
    } else if (data.t === "answer" && pc && peer && peer.id === from) {
      ringStop(); status("Ulanmoqda…");
      await pc.setRemoteDescription({ type: "answer", sdp: data.sdp }); flush();
    } else if (data.t === "ice") {
      if (pc && pc.remoteDescription) { try { await pc.addIceCandidate(data.c); } catch (e) {} }
      else if ((peer && peer.id === from) || (incoming && incoming.id === from)) pendingIce.push(data.c);
    } else if ((data.t === "end" || data.t === "reject" || data.t === "busy") && ((peer && peer.id === from) || (incoming && incoming.id === from))) {
      end(false, data.t === "busy" ? "Band" : data.t === "reject" ? "Rad etildi" : "Qo'ng'iroq tugadi");
    }
  });

  $("cacc").onclick = accept;
  $("cdec").onclick = () => { if (incoming) sig(incoming.id, { t: "reject" }); end(false); };
  $("cend").onclick = () => end(true);
  $("cmic").onclick = () => {
    const t = stream.getAudioTracks()[0]; if (!t) return; t.enabled = !t.enabled;
    $("cmic").classList.toggle("off", !t.enabled);
    $("cmic").querySelector("use").setAttribute("href", t.enabled ? "#i-mic" : "#i-micoff");
  };
  $("ccam").onclick = () => {
    const t = stream.getVideoTracks()[0]; if (!t) return; t.enabled = !t.enabled;
    $("ccam").classList.toggle("off", !t.enabled);
    $("ccam").querySelector("use").setAttribute("href", t.enabled ? "#i-video" : "#i-videooff");
  };
  $("cflip").onclick = async () => {
    try {
      facing = facing === "user" ? "environment" : "user";
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing } });
      const nt = s.getVideoTracks()[0], sender = pc.getSenders().find((x) => x.track && x.track.kind === "video");
      await sender.replaceTrack(nt);
      stream.getVideoTracks().forEach((t) => { t.stop(); stream.removeTrack(t); });
      stream.addTrack(nt); $("cl").srcObject = stream;
    } catch (e) {}
  };
  document.querySelectorAll("[data-call]").forEach((b) =>
    b.addEventListener("click", () => start(+b.dataset.id, b.dataset.name, b.dataset.call)));
  window.addEventListener("beforeunload", () => { if (peer) sig(peer.id, { t: "end" }); });
})();
