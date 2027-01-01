(async function () {
  const $ = (i) => document.getElementById(i), room = document.querySelector(".gc").dataset.room, grid = $("grid");
  const url = (p) => (location.protocol === "https:" ? "wss://" : "ws://") + location.host + p;
  const peers = new Map(), MAX = 5;
  let stream, me, ws, facing = "user";
  const VID = (f) => ({ facingMode: f, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } });
  // Har bir ishtirokchiga video 1.2 Mbit/s gacha: bir necha kishi bo'lganda ham qotmasligi uchun
  const tune = (pc) => pc.getSenders().forEach((s) => {
    if (!s.track) return;
    try {
      const p = s.getParameters();
      if (!p.encodings || !p.encodings.length) p.encodings = [{}];
      if (s.track.kind === "video") { p.encodings[0].maxBitrate = 1200000; p.encodings[0].maxFramerate = 30; p.degradationPreference = "balanced"; }
      else p.encodings[0].maxBitrate = 64000;
      s.setParameters(p).catch(() => {});
    } catch (e) {}
  });
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: VID(facing), audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
      .catch(() => navigator.mediaDevices.getUserMedia({ video: { facingMode: facing }, audio: true }));
  }
  catch (e) { $("gst").textContent = "Kamera va mikrofonga ruxsat bering, keyin sahifani yangilang"; return; }
  function tile(id, name, s) {
    let box = grid.querySelector('[data-id="' + id + '"]');
    if (!box) {
      box = document.createElement("figure"); box.dataset.id = id;
      const v = document.createElement("video"), c = document.createElement("figcaption");
      v.autoplay = v.playsInline = true; v.muted = id === "me"; c.textContent = name; box.append(v, c); grid.appendChild(box);
    }
    const v = box.firstChild; v.srcObject = s; v.play().catch(() => {});
  }
  const drop = (id) => { const p = peers.get(id); if (p) p.pc.close(); peers.delete(id); grid.querySelector('[data-id="' + id + '"]')?.remove(); };
  const send = (m) => ws.readyState === 1 && ws.send(JSON.stringify(m));
  function peer(id, name) {
    if (peers.has(id)) return peers.get(id);
    const pc = new RTCPeerConnection({ iceServers: ICE, bundlePolicy: "max-bundle" }), p = { pc, chain: Promise.resolve() };
    peers.set(id, p);
    stream.getTracks().forEach((t) => pc.addTrack(t, stream));
    pc.onicecandidate = (e) => e.candidate && send({ to: id, t: "ice", c: e.candidate });
    pc.ontrack = (e) => tile(id, name, e.streams[0]);
    pc.onconnectionstatechange = () => { if (pc.connectionState === "connected") tune(pc); else if (pc.connectionState === "failed") { drop(id); $("gst").textContent = name + " bilan ulanib bo‘lmadi"; } };
    return p;
  }
  async function handle(m) {
    if (m.t === "leave") return drop(m.sender);
    if (m.t === "full") { $("gst").textContent = "Qo‘ng‘iroq to‘lgan (6 kishi)"; return; }
    if (m.t === "join" && !peers.has(m.sender) && peers.size >= MAX) return send({ to: m.sender, t: "full" });
    const p = peer(m.sender, m.name), pc = p.pc;
    p.chain = p.chain.then(async () => {
      if (m.t === "join") { await pc.setLocalDescription(await pc.createOffer()); send({ to: m.sender, t: "offer", sdp: pc.localDescription.sdp }); }
      else if (m.t === "offer") {
        if (pc.signalingState === "have-local-offer") { if (me < m.sender) return; await pc.setLocalDescription({ type: "rollback" }); }
        await pc.setRemoteDescription({ type: "offer", sdp: m.sdp }); await pc.setLocalDescription(await pc.createAnswer());
        send({ to: m.sender, t: "answer", sdp: pc.localDescription.sdp });
      } else if (m.t === "answer") await pc.setRemoteDescription({ type: "answer", sdp: m.sdp });
      else if (m.t === "ice") await pc.addIceCandidate(m.c);
    }).catch((e) => console.warn(e));
  }
  function announce() {
    const c = new WebSocket(url("/ws/chat/" + room + "/"));
    c.onopen = () => { c.send(JSON.stringify({ text: "📹 Guruh video qo‘ng‘irog‘i boshlandi: " + location.origin + "/gcall/" + room + "/" })); setTimeout(() => c.close(), 1000); };
  }
  let lk = null;
  const toggle = (btn, kind, icon) => ($(btn).onclick = () => { const t = stream.getTracks().find((x) => x.kind === kind); t.enabled = !t.enabled; $(btn).textContent = icon + (t.enabled ? " Yoniq" : " O‘chiq"); });
  toggle("mic", "audio", "🎤"); toggle("cam", "video", "📹");
  $("turn").onclick = async () => {
    const next = facing === "user" ? "environment" : "user", old = stream.getVideoTracks()[0];
    old.stop();
    let t;
    try { t = (await navigator.mediaDevices.getUserMedia({ video: VID(next) })).getVideoTracks()[0]; facing = next; }
    catch (e) { t = (await navigator.mediaDevices.getUserMedia({ video: VID(facing) })).getVideoTracks()[0]; }
    t.enabled = old.enabled; stream.removeTrack(old); stream.addTrack(t); tile("me", "Siz", stream);
    if (lk) lk.localParticipant.videoTrackPublications.forEach((p) => p.track.replaceTrack(t));
    peers.forEach((p) => p.pc.getSenders().find((s) => s.track && s.track.kind === "video")?.replaceTrack(t));
  };
  tile("me", "Siz", stream);
  if (document.querySelector(".gc").dataset.sfu === "1") return sfu();
  ws = new WebSocket(url("/ws/gcall/" + room + "/"));
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === "me") { me = m.id; setTimeout(() => !peers.size && announce(), 2500); } else handle(m);
  };
  ws.onclose = () => { [...peers.keys()].forEach(drop); $("gst").textContent = "Aloqa uzildi. Sahifani yangilang."; };
  async function sfu() {
    const L = window.LivekitClient, r = await fetch("/gcall/" + room + "/token/");
    if (!r.ok) { $("gst").textContent = "Qo‘ng‘iroqqa ulanib bo‘lmadi"; return; }
    const { url: server, token } = await r.json();
    lk = new L.Room({ adaptiveStream: false, dynacast: true });  // tasvir to'xtab qolmasligi uchun
    lk.on(L.RoomEvent.TrackSubscribed, (track, pub, who) => {
      if (track.kind === "video") { const s = new MediaStream([track.mediaStreamTrack]); tile(who.sid, who.name, s); }
      else document.body.appendChild(track.attach());
    });
    lk.on(L.RoomEvent.ParticipantDisconnected, (who) => drop(who.sid));
    await lk.connect(server, token);
    const first = !lk.remoteParticipants.size;
    for (const t of stream.getTracks()) await lk.localParticipant.publishTrack(t, t.kind === "video"
      ? { simulcast: true, videoEncoding: { maxBitrate: 1700000, maxFramerate: 30 } } : { dtx: true, red: true });
    if (first) announce();
  }
})();
