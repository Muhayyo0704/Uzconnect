/* Jonli efir: boshlovchi har bir tomoshabinga WebRTC orqali to'g'ridan-to'g'ri uzatadi */
(function () {
  const root = document.getElementById("live");
  if (!root) return;
  const $ = (id) => document.getElementById(id);
  const id = root.dataset.id, host = root.dataset.host === "1", max = +root.dataset.max || 8;
  const v = $("v"), state = $("lstate"), chat = $("lchat");
  const wsUrl = (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws/live/" + id + "/";
  let ws, stream = null, facing = "user", pcs = new Map(), vpc = null, retry = null, chain = Promise.resolve();
  const send = (o) => ws && ws.readyState === 1 && ws.send(JSON.stringify(o));
  const queue = (fn) => { chain = chain.then(fn).catch((e) => console.error(e)); };
  const setState = (t) => { state.textContent = t; state.hidden = !t; };

  function addChat(u, t) {
    const d = document.createElement("div"); d.className = "lmsg";
    const b = document.createElement("b"); b.textContent = u + " ";
    const s = document.createElement("span"); s.textContent = t; d.append(b, s); chat.appendChild(d);
    while (chat.children.length > 40) chat.firstChild.remove();
    chat.scrollTop = chat.scrollHeight;
  }
  $("lf").addEventListener("submit", (e) => {
    e.preventDefault(); const t = $("lt").value.trim(); if (t) send({ text: t }); $("lt").value = "";
  });
  const count = () => { $("vc").textContent = pcs.size; send({ count: pcs.size }); };

  // ---------- Boshlovchi ----------
  const gum = () => navigator.mediaDevices.getUserMedia({
    video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } },
    audio: { echoCancellation: true, noiseSuppression: true } });

  async function hostPeer(from) {
    if (pcs.size >= max) return send({ to: from, data: { t: "full" } });
    const pc = new RTCPeerConnection({ iceServers: ICE });
    pcs.set(from, pc);
    stream.getTracks().forEach((t) => pc.addTrack(t, stream));
    pc.onicecandidate = (e) => e.candidate && send({ to: from, data: { t: "ice", c: e.candidate } });
    pc.onconnectionstatechange = () => {
      if (["failed", "closed"].includes(pc.connectionState)) { pc.close(); pcs.delete(from); count(); }
    };
    const offer = await pc.createOffer(); await pc.setLocalDescription(offer);
    send({ to: from, data: { t: "offer", sdp: offer.sdp } }); count();
  }
  function hostSig(from, d) {
    const pc = pcs.get(from);
    if (d.t === "join") { if (!pc) queue(() => hostPeer(from)); }
    else if (d.t === "answer" && pc) queue(() => pc.setRemoteDescription({ type: "answer", sdp: d.sdp }));
    else if (d.t === "ice" && pc) queue(() => pc.addIceCandidate(d.c).catch(() => {}));
    else if (d.t === "leave" && pc) { pc.close(); pcs.delete(from); count(); }
  }

  // ---------- Tomoshabin ----------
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
    else if (d.t === "full") { clearTimeout(retry); setState("Efir to'lgan. Keyinroq urinib ko'ring."); }
  }

  function connect() {
    ws = new WebSocket(wsUrl);
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.hello) { if (!host) { setState("Efir kutilmoqda…"); join(); } else { setState(""); count(); } }
      else if (m.sig) host ? hostSig(m.sig.from, m.sig.data) : viewSig(m.sig.data);
      else if (m.chat) addChat(m.chat.user, m.chat.text);
      else if (m.count !== undefined) $("vc").textContent = m.count;
      else if (m.ended) { clearTimeout(retry); if (vpc) vpc.close(); v.srcObject = null; setState("Efir tugadi"); ws.onclose = null; }
    };
    ws.onclose = () => { if (!host) setTimeout(connect, 2000); else setState("Aloqa uzildi. Sahifani yangilang."); };
  }

  if (host) {
    setState("Kamera yoqilmoqda…");
    gum().then((s) => { stream = s; v.srcObject = s; v.muted = true; connect(); })
      .catch(() => setState("Kamera va mikrofonga ruxsat bering, so'ng sahifani yangilang."));
    $("bmic").onclick = () => {
      const t = stream.getAudioTracks()[0]; if (!t) return; t.enabled = !t.enabled;
      $("bmic").classList.toggle("off", !t.enabled);
      $("bmic").querySelector("use").setAttribute("href", t.enabled ? "#i-mic" : "#i-micoff");
    };
    $("bcam").onclick = () => {
      const t = stream.getVideoTracks()[0]; if (!t) return; t.enabled = !t.enabled;
      $("bcam").classList.toggle("off", !t.enabled);
      $("bcam").querySelector("use").setAttribute("href", t.enabled ? "#i-video" : "#i-videooff");
    };
    $("bflip").onclick = async () => {
      try {
        facing = facing === "user" ? "environment" : "user";
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing } });
        const nt = s.getVideoTracks()[0];
        for (const pc of pcs.values()) { const sd = pc.getSenders().find((x) => x.track && x.track.kind === "video"); if (sd) await sd.replaceTrack(nt); }
        stream.getVideoTracks().forEach((t) => { t.stop(); stream.removeTrack(t); });
        stream.addTrack(nt); v.srcObject = stream;
      } catch (e) {}
    };
    $("bend").onclick = () => {
      if (!confirm("Efirni tugatamizmi?")) return;
      send({ end: true }); if (stream) stream.getTracks().forEach((t) => t.stop()); location.href = "/live/";
    };
  } else {
    v.muted = true; connect();
    $("bunmute").onclick = () => { v.muted = !v.muted; v.play().catch(() => {}); $("bunmute").classList.toggle("off", v.muted); };
    $("bunmute").classList.add("off");
  }
})();
