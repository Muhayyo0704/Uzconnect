/* Ovozli va video qo'ng'iroq (WebRTC). Signal: /ws/notify/ orqali, faqat shaxsiy suhbatdoshlar o'rtasida */
(function () {
  if (!window.UC) return;
  const ov = document.createElement("div");
  ov.id = "call"; ov.hidden = true;
  ov.innerHTML =
    '<video id="cr" playsinline autoplay></video>' +
    '<div class="cwho"><div class="av" id="cav"><img alt=""></div></div>' +
    '<video id="cl" playsinline autoplay muted></video>' +
    '<div class="cinfo"><b id="cn"></b><small id="cs"></small></div>' +
    '<div class="cbar"><div id="cin" class="cgroup">' +
    '<button class="cbtn red" id="cdec"><svg class="i"><use href="#i-phone"/></svg></button>' +
    '<button class="cbtn green" id="cacc"><svg class="i"><use href="#i-phone"/></svg></button></div>' +
    '<div id="cact" class="cgroup">' +
    '<button class="cbtn" id="cmic"><svg class="i"><use href="#i-mic"/></svg></button>' +
    '<button class="cbtn" id="ccam"><svg class="i"><use href="#i-video"/></svg></button>' +
    '<button class="cbtn" id="cflip"><svg class="i"><use href="#i-flip"/></svg></button>' +
    '<button class="cbtn red" id="cend"><svg class="i"><use href="#i-phone"/></svg></button></div></div>';
  document.body.appendChild(ov);
  const $ = (id) => document.getElementById(id);
  $("cdec").setAttribute("aria-label", T.decline); $("cacc").setAttribute("aria-label", T.accept);
  $("cmic").setAttribute("aria-label", T.mic); $("ccam").setAttribute("aria-label", T.cam);
  $("cflip").setAttribute("aria-label", T.flip); $("cend").setAttribute("aria-label", T.hangup);
  const sig = (to, data) => UC.send({ call: { to, data } });

  let pc = null, stream = null, peer = null, incoming = null, pendingIce = [], tick = null, t0 = 0, facing = "user";
  let ac = null, ringT = null, caller = false, tries = 0, lostT = null, waitT = null, lock = null;
  const RING_MS = 60000;

  function ringStart() {
    ringStop();
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      if (ac.state === "suspended") ac.resume().catch(() => {});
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

  // Sifat: HD video (1280x720, 30 kadr), toza ovoz
  const AUDIO = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  const VIDEO = () => ({ facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } });
  async function media(kind) {
    const gum = (c) => navigator.mediaDevices.getUserMedia(c);
    let s;
    try { s = await gum({ audio: AUDIO, video: kind === "video" ? VIDEO() : false }); }
    catch (e) {
      if (kind !== "video") throw e;
      s = await gum({ audio: true, video: { facingMode: facing } });   // eski telefonlar uchun oddiy so'rov
    }
    s.getVideoTracks().forEach((t) => { try { t.contentHint = "motion"; } catch (e) {} });
    return s;
  }
  // Yuborish tezligi: video 2.5 Mbit/s gacha, ovoz 64 kbit/s. Internet sust bo'lsa brauzer o'zi pasaytiradi, qotmaydi.
  function tune() {
    if (!pc) return;
    pc.getSenders().forEach((s) => {
      if (!s.track) return;
      try {
        const p = s.getParameters();
        if (!p.encodings || !p.encodings.length) p.encodings = [{}];
        if (s.track.kind === "video") { p.encodings[0].maxBitrate = 2500000; p.encodings[0].maxFramerate = 30; p.degradationPreference = "balanced"; }
        else p.encodings[0].maxBitrate = 64000;
        s.setParameters(p).catch(() => {});
      } catch (e) {}
    });
  }
  async function wake(on) {
    try {
      if (on && navigator.wakeLock && !lock) lock = await navigator.wakeLock.request("screen");
      else if (!on && lock) { lock.release().catch(() => {}); lock = null; }
    } catch (e) { lock = null; }
  }

  function show(id, name, kind, inc) {
    ov.hidden = false; document.body.classList.add("noscroll");
    ov.classList.toggle("audio", kind !== "video");
    $("cn").textContent = name; $("cav").querySelector("img").src = UC.avatar(id);
    $("cin").hidden = !inc; $("cact").hidden = inc;
    $("ccam").hidden = $("cflip").hidden = kind !== "video";
    $("cl").hidden = kind !== "video" || inc;
  }
  // Aloqa uzilsa qo'ng'iroq tugamaydi: qayta ulanishga urinadi
  async function restart() {
    if (!pc || !peer) return;
    if (++tries > 4) return end(true, T.conn_lost);
    status(T.connecting);
    clearTimeout(lostT); lostT = setTimeout(restart, 7000);
    if (!caller) return sig(peer.id, { t: "re-req" });
    if (pc.signalingState !== "stable") return;
    try {
      const offer = await pc.createOffer({ iceRestart: true }); await pc.setLocalDescription(offer);
      sig(peer.id, { t: "re", sdp: offer.sdp });
    } catch (e) {}
  }
  function makePC() {
    const me = (pc = new RTCPeerConnection({ iceServers: ICE, bundlePolicy: "max-bundle", iceCandidatePoolSize: 2 }));
    pc.onicecandidate = (e) => e.candidate && peer && sig(peer.id, { t: "ice", c: e.candidate });
    pc.ontrack = (e) => {
      const v = $("cr");
      if (v.srcObject !== e.streams[0]) v.srcObject = e.streams[0];
      v.play().catch(() => {});
    };
    pc.onconnectionstatechange = () => {
      if (pc !== me) return;
      const st = pc.connectionState;
      clearTimeout(lostT);
      if (st === "connected") {
        ringStop(); clearTimeout(waitT); tries = 0; tune(); wake(true);
        if (!t0) t0 = Date.now();
        clearInterval(tick);
        tick = setInterval(() => {
          const s = Math.floor((Date.now() - t0) / 1000);
          status(String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0"));
        }, 500);
      } else if (st === "disconnected") {
        clearInterval(tick); status(T.connecting);
        lostT = setTimeout(restart, 3000);
      } else if (st === "failed") {
        clearInterval(tick); restart();
      }
    };
    stream.getTracks().forEach((t) => pc.addTrack(t, stream));
    $("cl").srcObject = stream;
  }
  async function flush() {
    const list = pendingIce; pendingIce = [];
    for (const c of list) { try { await pc.addIceCandidate(c); } catch (e) {} }
  }

  async function start(id, name, kind) {
    if (pc || incoming || peer) return;
    caller = true; tries = 0; t0 = 0;
    peer = { id, name, kind }; show(id, name, kind, false); status(T.calling); ringStart();
    try { stream = await media(kind); } catch (e) { return end(false, T.perm_err); }
    if (!peer) { stream.getTracks().forEach((t) => t.stop()); stream = null; return; }
    makePC();
    try {
      const offer = await pc.createOffer(); await pc.setLocalDescription(offer);
      sig(id, { t: "offer", sdp: offer.sdp, kind });
    } catch (e) { return end(false, T.conn_lost); }
    clearTimeout(waitT);
    waitT = setTimeout(() => { if (pc && pc.connectionState !== "connected") end(true, T.call_ended); }, RING_MS);
  }
  async function accept() {
    if (!incoming) return;
    const inc = incoming; incoming = null; ringStop(); clearTimeout(waitT);
    caller = false; tries = 0; t0 = 0;
    peer = { id: inc.id, name: inc.name, kind: inc.kind }; show(inc.id, inc.name, inc.kind, false); status(T.connecting);
    try { stream = await media(inc.kind); } catch (e) { sig(inc.id, { t: "reject" }); return end(false, T.perm_err); }
    if (!peer) { stream.getTracks().forEach((t) => t.stop()); stream = null; return; }
    makePC();
    try {
      await pc.setRemoteDescription({ type: "offer", sdp: inc.sdp }); await flush();
      const ans = await pc.createAnswer(); await pc.setLocalDescription(ans);
      sig(inc.id, { t: "answer", sdp: ans.sdp });
    } catch (e) { return end(true, T.conn_lost); }
    waitT = setTimeout(() => { if (pc && pc.connectionState !== "connected") end(true, T.conn_lost); }, 30000);
  }
  function end(notify, msg) {
    ringStop(); clearInterval(tick); clearTimeout(lostT); clearTimeout(waitT); wake(false);
    if (notify && peer) sig(peer.id, { t: "end" });
    if (stream) stream.getTracks().forEach((t) => t.stop());
    if (pc) { pc.onconnectionstatechange = null; pc.close(); }
    pc = stream = incoming = null; pendingIce = []; t0 = 0; $("cr").srcObject = $("cl").srcObject = null;
    const hide = () => { if (!pc && !incoming && !peer) { ov.hidden = true; document.body.classList.remove("noscroll"); } };
    peer = null;
    if (msg) { status(msg); setTimeout(hide, 1600); } else hide();
  }

  UC.on(async (m) => {
    if (!m.call) return;
    const { from, name, data } = m.call;
    if (!data || typeof data !== "object") return;
    const mine = peer && peer.id === from, ringing = incoming && incoming.id === from;
    if (data.t === "blocked") { if (mine) end(false, T.calls_off); return; }
    if (data.t === "offer") {
      // o'sha odamdan takror kelgan chaqiruv (aloqa qayta ulanganda): "band" demaymiz, jiringlash davom etadi
      if (ringing) { incoming.sdp = data.sdp; incoming.kind = data.kind; pendingIce = []; return; }
      if (mine) return;
      if (pc || incoming || peer) return sig(from, { t: "busy" });
      incoming = { id: from, name, kind: data.kind, sdp: data.sdp }; pendingIce = [];
      show(from, name, data.kind, true); status(data.kind === "video" ? T.in_video : T.in_audio);
      ringStart(); navigator.vibrate && navigator.vibrate([300, 200, 300, 200, 300]);
      clearTimeout(waitT);
      waitT = setTimeout(() => { if (incoming && incoming.id === from) end(false, T.call_ended); }, RING_MS);
    } else if (data.t === "answer" && pc && mine && caller) {
      if (pc.signalingState !== "have-local-offer") return;
      ringStop(); status(T.connecting);
      try { await pc.setRemoteDescription({ type: "answer", sdp: data.sdp }); await flush(); } catch (e) { end(true, T.conn_lost); }
    } else if (data.t === "re" && pc && mine && !caller) {
      try {
        await pc.setRemoteDescription({ type: "offer", sdp: data.sdp }); await flush();
        const ans = await pc.createAnswer(); await pc.setLocalDescription(ans);
        sig(from, { t: "re-ans", sdp: ans.sdp });
      } catch (e) {}
    } else if (data.t === "re-ans" && pc && mine && caller) {
      if (pc.signalingState !== "have-local-offer") return;
      try { await pc.setRemoteDescription({ type: "answer", sdp: data.sdp }); await flush(); } catch (e) {}
    } else if (data.t === "re-req" && pc && mine && caller) {
      restart();
    } else if (data.t === "ice") {
      if (pc && mine && pc.remoteDescription && !pendingIce.length) { try { await pc.addIceCandidate(data.c); } catch (e) {} }
      else if (mine || ringing) pendingIce.push(data.c);
    } else if (data.t === "elsewhere") {
      if (ringing) end(false);
    } else if ((data.t === "end" || data.t === "reject" || data.t === "busy") && (mine || ringing)) {
      end(false, data.t === "busy" ? T.busy : data.t === "reject" ? T.rejected : T.call_ended);
    }
  });

  $("cacc").onclick = accept;
  $("cdec").onclick = () => { if (incoming) sig(incoming.id, { t: "reject" }); end(false); };
  $("cend").onclick = () => end(true);
  const toggle = (btn, getTrack, on, off) => () => {
    const t = getTrack(); if (!t) return; t.enabled = !t.enabled;
    btn.classList.toggle("off", !t.enabled);
    btn.querySelector("use").setAttribute("href", t.enabled ? on : off);
  };
  $("cmic").onclick = toggle($("cmic"), () => stream && stream.getAudioTracks()[0], "#i-mic", "#i-micoff");
  $("ccam").onclick = toggle($("ccam"), () => stream && stream.getVideoTracks()[0], "#i-video", "#i-videooff");
  let flipping = false;
  $("cflip").onclick = async () => {
    if (flipping || !pc || !stream) return;
    flipping = true;
    const old = stream.getVideoTracks()[0], was = facing, on = old ? old.enabled : true;
    const cam = async () => (await navigator.mediaDevices.getUserMedia({ video: VIDEO() })).getVideoTracks()[0];
    try {
      if (old) { old.stop(); stream.removeTrack(old); }   // ko'p telefonlarda avval eski kamera yopilishi shart
      facing = was === "user" ? "environment" : "user";
      let nt;
      try { nt = await cam(); } catch (e) { facing = was; nt = await cam(); }
      try { nt.contentHint = "motion"; } catch (e) {}
      nt.enabled = on;
      if (!pc || !stream) { nt.stop(); return; }
      const sender = pc.getSenders().find((x) => x.track && x.track.kind === "video") || pc.getSenders().find((x) => !x.track);
      if (sender) await sender.replaceTrack(nt);
      stream.addTrack(nt); $("cl").srcObject = stream; $("cl").classList.toggle("back", facing !== "user");
      tune();
    } catch (e) {} finally { flipping = false; }
  };
  document.querySelectorAll("[data-call]").forEach((b) =>
    b.addEventListener("click", () => start(+b.dataset.id, b.dataset.name, b.dataset.call)));
  window.addEventListener("beforeunload", () => { if (peer) sig(peer.id, { t: "end" }); });
})();
