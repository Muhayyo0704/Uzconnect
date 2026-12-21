(function () {
  const root = document.getElementById("live"); if (!root) return;
  const $ = (id) => document.getElementById(id);
  const id = root.dataset.id, host = root.dataset.host === "1", me = root.dataset.user;
  const v = $("v"), state = $("lstate"), chat = $("lchat"), fxSelect = $("fxSelect");
  const wsUrl = (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws/live/" + encodeURIComponent(id) + "/";
  let ws, stream = null, facing = "user", pcs = new Map(), vpc = null, muted = false;
  const send = (o) => ws && ws.readyState === 1 && ws.send(JSON.stringify(o));

  if (fxSelect && v) {
    fxSelect.onchange = () => { v.className = fxSelect.value; };
  }

  function addChat(u, t, isHost) {
    if (!chat) return;
    const d = document.createElement("div"); d.className = "lmsg";
    d.innerHTML = `<b>@${u}</b>${isHost ? " [ADMIN]" : ""}: <span>${t}</span>`;
    chat.appendChild(d); chat.scrollTop = chat.scrollHeight;
  }
  const lf = $("lf");
  if (lf) lf.onsubmit = (e) => { e.preventDefault(); const lt = $("lt"); if (lt && lt.value.trim()) { send({ text: lt.value.trim() }); lt.value = ""; } };

  const hb = $("bheart");
  if (hb) hb.onclick = () => send({ like: 1 });

  function flyHeart() {
    const h = document.getElementById("hearts"); if (!h) return;
    const el = document.createElement("span"); el.className = "fh"; el.textContent = "❤";
    h.appendChild(el); setTimeout(() => el.remove(), 2200);
  }

  async function gum() {
    return navigator.mediaDevices.getUserMedia({
      video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: { echoCancellation: true, noiseSuppression: true }
    });
  }

  function connect() {
    ws = new WebSocket(wsUrl);
    ws.onmessage = async (e) => {
      const m = JSON.parse(e.data);
      if (m.hello) {
        if ($("lk")) $("lk").textContent = m.hello.likes;
        if (!host) send({ sig: { t: "join" } });
      } else if (m.chat) addChat(m.chat.user, m.chat.text, m.chat.host);
      else if (m.heart) { if ($("lk")) $("lk").textContent = m.likes; flyHeart(); }
      else if (m.sig && m.from !== me) {
        const d = m.sig;
        if (host && d.t === "join" && stream) {
          const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
          pcs.set(m.from, pc);
          stream.getTracks().forEach((t) => pc.addTrack(t, stream));
          pc.onicecandidate = (ev) => ev.candidate && send({ sig: { t: "ice", c: ev.candidate } });
          const offer = await pc.createOffer(); await pc.setLocalDescription(offer);
          send({ sig: { t: "offer", sdp: offer.sdp } });
        } else if (host && d.t === "answer") {
          const pc = pcs.get(m.from); if (pc) await pc.setRemoteDescription({ type: "answer", sdp: d.sdp });
        } else if (!host && d.t === "offer") {
          vpc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
          vpc.ontrack = (ev) => {
            if (v) { v.srcObject = ev.streams[0]; v.muted = muted; v.play().catch(() => {}); }
            if (state) state.hidden = true;
          };
          vpc.onicecandidate = (ev) => ev.candidate && send({ sig: { t: "ice", c: ev.candidate } });
          await vpc.setRemoteDescription({ type: "offer", sdp: d.sdp });
          const ans = await vpc.createAnswer(); await vpc.setLocalDescription(ans);
          send({ sig: { t: "answer", sdp: ans.sdp } });
        } else if (d.t === "ice") {
          const target = host ? pcs.get(m.from) : vpc;
          if (target) await target.addIceCandidate(d.c).catch(() => {});
        }
      } else if (m.ended) {
        if (state) { state.textContent = "Efir tugadi"; state.hidden = false; }
      }
    };
  }

  if (host) {
    gum().then((s) => {
      stream = s;
      if (v) { v.srcObject = s; v.muted = true; v.play().catch(() => {}); }
      connect();
    }).catch(() => { if (state) { state.textContent = "Kamera/mikrofon ruxsati kerak"; state.hidden = false; } });
    if ($("bmic")) $("bmic").onclick = () => { const t = stream && stream.getAudioTracks()[0]; if (t) t.enabled = !t.enabled; };
    if ($("bcam")) $("bcam").onclick = () => { const t = stream && stream.getVideoTracks()[0]; if (t) t.enabled = !t.enabled; };
    if ($("bflip")) $("bflip").onclick = async () => { facing = facing === "user" ? "environment" : "user"; stream.getTracks().forEach((t) => t.stop()); stream = await gum(); if (v) v.srcObject = stream; };
    if ($("bend")) $("bend").onclick = () => { send({ end: true }); location.href = "/live/"; };
  } else {
    if (state) { state.textContent = "Efirga ulanmoqda..."; state.hidden = false; }
    connect();
    if ($("bunmute")) $("bunmute").onclick = () => {
      muted = !muted;
      if (v) { v.muted = muted; v.play().catch(() => {}); }
      $("bunmute").textContent = muted ? "🔇" : "🔊";
    };
  }
})();
