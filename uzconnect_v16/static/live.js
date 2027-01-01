/* Jonli efir: yuraklar, izohlar, 1 soatlik taymer.
   Media: LiveKit sozlangan bo'lsa ko'plab tomoshabin (SFU), aks holda to'g'ridan-to'g'ri WebRTC (8 tomoshabingacha). */
(function () {
  const root = document.getElementById("live");
  if (!root) return;
  const $ = (id) => document.getElementById(id);
  const id = root.dataset.id, host = root.dataset.host === "1", max = +root.dataset.max || 8, me = root.dataset.user;
  const sfu = root.dataset.sfu === "1" && !!window.LivekitClient;
  const v = $("v"), state = $("lstate"), chat = $("lchat");
  const wsUrl = (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws/live/" + id + "/";
  let ws, stream = null, facing = "user", pcs = new Map(), vpc = null, retry = null, chain = Promise.resolve();
  let lk = null, audioEls = [], muted = true, endAt = 0, timerI = null, heartsLeft = 100, pending = 0, likeT = null, finished = false;
  const send = (o) => ws && ws.readyState === 1 && ws.send(JSON.stringify(o));
  const queue = (fn) => { chain = chain.then(fn).catch((e) => console.error(e)); };
  const setState = (t) => { state.textContent = t; state.hidden = !t; };
  const toast = (t) => { setState(t); setTimeout(() => { if (state.textContent === t && !finished) setState(""); }, 2200); };

  // ---------- Izohlar ----------
  function addChat(u, t, isHost) {
    const stick = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 90;
    const d = document.createElement("div"); d.className = "lmsg" + (isHost ? " host" : "");
    d.dataset.u = u;
    const b = document.createElement("b"); b.textContent = u;
    d.appendChild(b);
    if (isHost) { const g = document.createElement("em"); g.textContent = T.host_badge; d.appendChild(g); }
    const s = document.createElement("span"); s.textContent = t; d.appendChild(s);
    chat.appendChild(d);
    while (chat.children.length > 120) chat.firstChild.remove();
    if (stick || u === me) chat.scrollTop = chat.scrollHeight;
  }
  if (host) chat.addEventListener("click", (e) => {      // izoh ustiga bosilsa: shu odamga javob yozish
    const m = e.target.closest(".lmsg"); if (!m || m.dataset.u === me) return;
    const i = $("lt"); i.value = "@" + m.dataset.u + " "; i.focus();
  });
  $("lf").addEventListener("submit", (e) => {
    e.preventDefault(); const t = $("lt").value.trim(); if (t) send({ text: t }); $("lt").value = "";
  });

  // ---------- Yuraklar ----------
  const hearts = $("hearts");
  function fly(n) {
    for (let k = 0; k < n && hearts.children.length < 50; k++) {
      const h = document.createElement("span"); h.className = "fh"; h.textContent = "❤";
      h.style.setProperty("--x", (Math.random() * 70 - 50) + "px"); h.style.setProperty("--r", (Math.random() * 50 - 25) + "deg");
      h.style.setProperty("--hr", Math.floor(Math.random() * 70 - 20) + "deg"); h.style.animationDelay = k * 70 + "ms";
      hearts.appendChild(h); setTimeout(() => h.remove(), 2800 + k * 70);
    }
  }
  const hb = $("bheart");
  let fires = 100;
  if ($("bfire")) $("bfire").onclick = () => { if (fires-- > 0) send({ fire: 1 }); else $("bfire").disabled = true; };
  if (hb) hb.addEventListener("click", () => {
    if (heartsLeft <= 0) return toast(T.hearts_max);
    heartsLeft--; pending++; fly(1); hb.classList.add("tap"); setTimeout(() => hb.classList.remove("tap"), 160);
    if (heartsLeft <= 0) { hb.disabled = true; toast(T.hearts_max); }
    clearTimeout(likeT);
    likeT = setTimeout(() => { while (pending > 0) { const k = Math.min(pending, 5); send({ like: k }); pending -= k; } }, 250);
  });

  // ---------- Taymer (efir 1 soat) ----------
  function startTimer(left) {
    endAt = Date.now() + left * 1000; const el = $("ltime"); el.hidden = false;
    clearInterval(timerI);
    timerI = setInterval(() => {
      const s = Math.max(0, Math.round((endAt - Date.now()) / 1000));
      el.textContent = String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0") + " " + T.left;
      el.classList.toggle("warn", s < 300);
    }, 1000);
  }

  // ---------- Oddiy rejim: boshlovchi -> har bir tomoshabinga WebRTC ----------
  const gum = () => navigator.mediaDevices.getUserMedia({
    video: { facingMode: facing, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } },
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
  let fx = null;
  const withFx = async () => { const cam = await gum(); try { fx = await UCFX(cam); return fx.stream; } catch (e) { return cam; } };
  async function hostPeer(from) {
    if (pcs.size >= max) return send({ to: from, data: { t: "full" } });
    const pc = new RTCPeerConnection({ iceServers: ICE });
    pcs.set(from, pc);
    stream.getTracks().forEach((t) => pc.addTrack(t, stream));
    pc.onicecandidate = (e) => e.candidate && send({ to: from, data: { t: "ice", c: e.candidate } });
    pc.onconnectionstatechange = () => { if (["failed", "closed"].includes(pc.connectionState)) { pc.close(); pcs.delete(from); } };
    pc.addEventListener("connectionstatechange", () => pc.connectionState === "connected" && sharp(pc));
    const offer = await pc.createOffer(); await pc.setLocalDescription(offer);
    send({ to: from, data: { t: "offer", sdp: offer.sdp } });
  }
  function hostSig(from, d) {
    const pc = pcs.get(from);
    if (d.t === "join") { if (!pc) queue(() => hostPeer(from)); }
    else if (d.t === "answer" && pc) queue(() => pc.setRemoteDescription({ type: "answer", sdp: d.sdp }));
    else if (d.t === "ice" && pc) queue(() => pc.addIceCandidate(d.c).catch(() => {}));
    else if (d.t === "leave" && pc) { pc.close(); pcs.delete(from); }
  }
  const join = () => { send({ to: "host", data: { t: "join" } }); retry = setTimeout(join, 3000); };
  function viewSig(d) {
    if (d.t === "offer") {
      clearTimeout(retry);
      queue(async () => {
        if (vpc) vpc.close();
        vpc = new RTCPeerConnection({ iceServers: ICE });
        vpc.ontrack = (e) => { v.srcObject = e.streams[0]; v.play().catch(() => {}); setState(""); };
        vpc.onicecandidate = (e) => e.candidate && send({ data: { t: "ice", c: e.candidate } });
        await vpc.setRemoteDescription({ type: "offer", sdp: d.sdp });
        const ans = await vpc.createAnswer(); await vpc.setLocalDescription(ans);
        send({ data: { t: "answer", sdp: ans.sdp } });
      });
    } else if (d.t === "ice" && vpc) queue(() => vpc.addIceCandidate(d.c).catch(() => {}));
    else if (d.t === "full") { clearTimeout(retry); setState(T.full); }
  }

  // ---------- LiveKit rejimi (ko'plab tomoshabin) ----------
  async function sfuConnect() {
    const r = await fetch("/live/" + id + "/token/", { method: "POST", headers: { "X-CSRFToken": CSRF } });
    if (!r.ok) { setState(T.error); return false; }
    const { token, url } = await r.json();
    const L = window.LivekitClient;
    lk = new L.Room({ adaptiveStream: true, dynacast: true });
    if (host) {
      await lk.connect(url, token);
      stream = await withFx();
      for (const t of stream.getTracks()) await lk.localParticipant.publishTrack(t, t.kind === "video" ? { source: L.Track.Source.Camera, videoEncoding: { maxBitrate: 3000000, maxFramerate: 30 }, simulcast: true } : { source: L.Track.Source.Microphone });
      v.srcObject = stream; v.muted = true;
    } else {
      lk.on(L.RoomEvent.TrackSubscribed, (track) => {
        if (track.kind === "video") { track.attach(v); v.play().catch(() => {}); setState(""); }
        else { const a = track.attach(); a.muted = muted; audioEls.push(a); document.body.appendChild(a); }
      });
      await lk.connect(url, token);
    }
    return true;
  }

  // ---------- Umumiy WebSocket ----------
  function connect() {
    ws = new WebSocket(wsUrl);
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.hello) {
        const h = m.hello; $("lk").textContent = h.likes; $("vc").textContent = h.viewers; heartsLeft = h.hearts_left;
        startTimer(h.left);
        if (hb && heartsLeft <= 0) hb.disabled = true;
        if (!host && !sfu) { setState(T.waiting); join(); }
        else if (!host) setState(T.waiting);
        else setState("");
      }
      else if (m.sig) host ? hostSig(m.sig.from, m.sig.data) : viewSig(m.sig.data);
      else if (m.fire) { if (hearts.children.length < 50) { const s = document.createElement("span"); s.textContent = "🔥"; s.style.cssText = "position:absolute;bottom:0;right:" + Math.random() * 60 + "px;font-size:30px"; hearts.appendChild(s); s.animate([{ transform: "translateY(0)", opacity: 1 }, { transform: "translateY(-260px)", opacity: 0 }], 2200); setTimeout(() => s.remove(), 2200); } }
      else if (m.chat) addChat(m.chat.user, m.chat.text, m.chat.host);
      else if (m.heart) { $("lk").textContent = m.likes; if (m.heart.u !== me) fly(m.heart.k); }
      else if (m.count !== undefined) $("vc").textContent = m.count;
      else if (m.ended) {
        finished = true; clearTimeout(retry); clearInterval(timerI);
        if (host) { if (stream) stream.getTracks().forEach((t) => t.stop()); if (fx) fx.stop(); }
        if (vpc) vpc.close(); if (lk) lk.disconnect(); v.srcObject = null;
        setState(m.reason === "limit" ? T.live_limit : T.live_ended); ws.onclose = null;
      }
    };
    ws.onclose = () => { if (finished) return; if (!host) setTimeout(connect, 2000); else setState(T.reload); };
  }

  // ---------- Boshlovchi boshqaruvi ----------
  if (host) {
    setState(T.cam_starting);
    const ready = sfu ? sfuConnect() : withFx().then((s) => { stream = s; v.srcObject = s; v.muted = true; return true; });
    Promise.resolve(ready).then((ok) => ok && connect()).catch(() => setState(T.cam_perm));
    const swap = (btn, on, off, enabled) => { btn.classList.toggle("off", !enabled); btn.querySelector("use").setAttribute("href", enabled ? on : off); };
    $("bmic").onclick = async () => {
      if (sfu) { const en = !lk.localParticipant.isMicrophoneEnabled; await lk.localParticipant.setMicrophoneEnabled(en); swap($("bmic"), "#i-mic", "#i-micoff", en); return; }
      const t = stream.getAudioTracks()[0]; if (!t) return; t.enabled = !t.enabled; swap($("bmic"), "#i-mic", "#i-micoff", t.enabled);
    };
    $("bcam").onclick = async () => {
      if (sfu) { const en = !lk.localParticipant.isCameraEnabled; await lk.localParticipant.setCameraEnabled(en); swap($("bcam"), "#i-video", "#i-videooff", en); return; }
      const t = stream.getVideoTracks()[0]; if (!t) return; t.enabled = !t.enabled; swap($("bcam"), "#i-video", "#i-videooff", t.enabled);
    };
    $("bflip").onclick = async () => {
      try {
        facing = facing === "user" ? "environment" : "user";
        v.classList.toggle("back", facing === "environment");
        if (fx) return await fx.flip(facing);
        if (sfu) {
          const pub = lk.localParticipant.getTrackPublication(window.LivekitClient.Track.Source.Camera);
          if (pub && pub.track) await pub.track.restartTrack({ facingMode: facing });
          return;
        }
        stream.getVideoTracks().forEach((t) => t.stop());
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } });
        const nt = s.getVideoTracks()[0];
        for (const pc of pcs.values()) { const sd = pc.getSenders().find((x) => x.track && x.track.kind === "video"); if (sd) await sd.replaceTrack(nt); }
        stream.getVideoTracks().forEach((t) => { t.stop(); stream.removeTrack(t); });
        stream.addTrack(nt); v.srcObject = stream;
      } catch (e) {}
    };
    $("bend").onclick = () => {
      if (!confirm(T.end_confirm)) return;
      finished = true; send({ end: true }); if (fx) fx.stop();
      if (stream) stream.getTracks().forEach((t) => t.stop());
      if (lk) lk.disconnect();
      location.href = "/live/";
    };
  } else {
    v.muted = true; connect();
    if (sfu) sfuConnect().catch(() => setState(T.error));
    $("bunmute").classList.add("off");
    $("bunmute").onclick = async () => {
      muted = !muted; v.muted = muted; v.play().catch(() => {});
      if (lk) { try { await lk.startAudio(); } catch (e) {} audioEls.forEach((a) => { a.muted = muted; a.play().catch(() => {}); }); }
      $("bunmute").classList.toggle("off", muted);
      $("bunmute").querySelector("use").setAttribute("href", muted ? "#i-volx" : "#i-vol");
    };
    $("bunmute").querySelector("use").setAttribute("href", "#i-volx");
  }
})();
