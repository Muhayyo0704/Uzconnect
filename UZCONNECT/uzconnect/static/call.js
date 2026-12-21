(function () {
  const $ = (id) => document.getElementById(id);
  const room = window.ROOM || "default";
  const mode = (window.CALL_MODE || "video").toLowerCase();
  const wsUrl = (p) => (location.protocol === "https:" ? "wss://" : "ws://") + location.host + p;

  const remoteV = $("remoteVideo");
  const localV = $("localVideo");
  const stateEl = $("callState");
  const brEl = $("callBitrate");

  const rtcConfig = {
    iceServers: [
      { urls: "stun:stun.l.google.com:19302" },
      { urls: "stun:stun1.l.google.com:19302" },
      { urls: "stun:stun2.l.google.com:19302" }
    ],
    sdpSemantics: "unified-plan"
  };


  if (window.TURN_CONFIG && window.TURN_CONFIG.urls) {
    const urls = window.TURN_CONFIG.urls.split(",").map((s) => s.trim()).filter(Boolean);
    if (urls.length) {
      const entry = { urls };
      if (window.TURN_CONFIG.username) entry.username = window.TURN_CONFIG.username;
      if (window.TURN_CONFIG.credential) entry.credential = window.TURN_CONFIG.credential;
      rtcConfig.iceServers.push(entry);
    }
  }

  let pc = null;
  let localStream = null;
  let facing = "user";
  let hdTier = 0; // 0: 720p HD, 1: 1080p FullHD
  let ws = null;
  let micOn = true;
  let camOn = mode !== "audio";

  const hdProfiles = [
    { width: { ideal: 1280, max: 1920 }, height: { ideal: 720, max: 1080 }, frameRate: { ideal: 30, max: 60 }, label: "720p HD" },
    { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30, max: 60 }, label: "1080p FHD" }
  ];

  function audioConstraints() {
    return {
      echoCancellation: { ideal: true },
      noiseSuppression: { ideal: true },
      autoGainControl: { ideal: true },
      channelCount: { ideal: 1 },
      sampleRate: { ideal: 48000 },
      sampleSize: { ideal: 16 }
    };
  }

  function videoConstraints() {
    if (mode === "audio") return false;
    const p = hdProfiles[hdTier % hdProfiles.length];
    return {
      facingMode: { ideal: facing },
      width: p.width,
      height: p.height,
      frameRate: p.frameRate
    };
  }

  function tuneSdp(sdp) {
    if (!sdp) return sdp;
    // Boost Opus stereo/high-quality speech bitrate & FEC
    sdp = sdp.replace(
      /a=fmtp:(\d+) minptime=10;useinbandfec=1/g,
      "a=fmtp:$1 minptime=10;useinbandfec=1;stereo=1;sprop-stereo=1;maxaveragebitrate=128000"
    );
    return sdp;
  }

  async function applySenderBitrates() {
    if (!pc) return;
    for (const sender of pc.getSenders()) {
      if (!sender.track) continue;
      const params = sender.getParameters();
      params.encodings = params.encodings && params.encodings.length ? params.encodings : [{}];
      if (sender.track.kind === "video") {
        params.encodings[0].maxBitrate = hdTier === 0 ? 2500000 : 4500000;
        params.encodings[0].maxFramerate = 30;
      } else if (sender.track.kind === "audio") {
        params.encodings[0].maxBitrate = 128000;
      }
      try { await sender.setParameters(params); } catch (_) {}
    }
  }

  async function startMedia() {
    const vCons = videoConstraints();
    try {
      localStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints(), video: vCons });
    } catch (_) {
      // Fallback to standard constraints if device rejects strict HD
      localStream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: mode === "audio" ? false : { facingMode: facing }
      });
    }
    if (localV) {
      localV.srcObject = localStream;
      localV.style.display = mode === "audio" ? "none" : "";
    }
    if (mode === "audio" && localStream.getVideoTracks().length) {
      localStream.getVideoTracks().forEach((t) => { t.enabled = false; });
    }
  }

  function ensurePeer() {
    if (pc) return pc;
    pc = new RTCPeerConnection(rtcConfig);
    if (localStream) {
      localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));
    }
    pc.ontrack = (e) => {
      if (remoteV && e.streams && e.streams[0]) {
        remoteV.srcObject = e.streams[0];
        if (stateEl) stateEl.textContent = "Ulandi • Tiniq";
      }
    };
    pc.onicecandidate = (e) => {
      if (e.candidate && ws && ws.readyState === 1) {
        ws.send(JSON.stringify({ type: "ice", candidate: e.candidate }));
      }
    };
    pc.onconnectionstatechange = () => {
      if (stateEl) stateEl.textContent = "Holat: " + pc.connectionState;
      if (pc.connectionState === "connected") applySenderBitrates();
    };
    return pc;
  }

  async function makeOffer() {
    const peer = ensurePeer();
    const offer = await peer.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: mode !== "audio" });
    offer.sdp = tuneSdp(offer.sdp);
    await peer.setLocalDescription(offer);
    if (ws && ws.readyState === 1) {
      ws.send(JSON.stringify({ type: "offer", sdp: peer.localDescription }));
    }
    applySenderBitrates();
  }

  function connectSignal() {
    ws = new WebSocket(wsUrl("/ws/call/" + encodeURIComponent(room) + "/"));
    ws.onopen = async () => {
      if (stateEl) stateEl.textContent = "Kutilyapti...";
      ws.send(JSON.stringify({ type: "join", mode }));
    };
    ws.onmessage = async (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch (_) { return; }
      const peer = ensurePeer();
      if (msg.type === "join") {
        await makeOffer();
      } else if (msg.type === "offer" && msg.sdp) {
        await peer.setRemoteDescription(new RTCSessionDescription(msg.sdp));
        const ans = await peer.createAnswer();
        ans.sdp = tuneSdp(ans.sdp);
        await peer.setLocalDescription(ans);
        ws.send(JSON.stringify({ type: "answer", sdp: peer.localDescription }));
        applySenderBitrates();
      } else if (msg.type === "answer" && msg.sdp) {
        await peer.setRemoteDescription(new RTCSessionDescription(msg.sdp));
        applySenderBitrates();
      } else if (msg.type === "ice" && msg.candidate) {
        try { await peer.addIceCandidate(new RTCIceCandidate(msg.candidate)); } catch (_) {}
      } else if (msg.type === "hangup") {
        if (stateEl) stateEl.textContent = "Suhbatdosh yakunladi";
      }
    };
    ws.onclose = () => { if (stateEl) stateEl.textContent = "Uzildi"; };
  }

  if ($("btnMic")) {
    $("btnMic").onclick = () => {
      if (!localStream) return;
      micOn = !micOn;
      localStream.getAudioTracks().forEach((t) => { t.enabled = micOn; });
      $("btnMic").textContent = micOn ? "🎤" : "🔇";
    };
  }

  if ($("btnCam")) {
    $("btnCam").onclick = () => {
      if (!localStream) return;
      camOn = !camOn;
      localStream.getVideoTracks().forEach((t) => { t.enabled = camOn; });
      $("btnCam").textContent = camOn ? "📷" : "🚫";
    };
  }

  if ($("btnSwitchCam")) {
    $("btnSwitchCam").onclick = async () => {
      facing = facing === "user" ? "environment" : "user";
      await startMedia();
      if (pc && localStream) {
        const vt = localStream.getVideoTracks()[0];
        const sender = pc.getSenders().find((s) => s.track && s.track.kind === "video");
        if (sender && vt) await sender.replaceTrack(vt);
      }
      applySenderBitrates();
    };
  }

  if ($("btnHdProfile")) {
    $("btnHdProfile").onclick = async () => {
      hdTier = (hdTier + 1) % hdProfiles.length;
      const lbl = hdProfiles[hdTier].label;
      if (brEl) brEl.textContent = `Audio: 128kbps • ${lbl}`;
      await startMedia();
      if (pc && localStream) {
        const vt = localStream.getVideoTracks()[0];
        const sender = pc.getSenders().find((s) => s.track && s.track.kind === "video");
        if (sender && vt) await sender.replaceTrack(vt);
      }
      applySenderBitrates();
    };
  }

  if ($("btnHangup")) {
    $("btnHangup").onclick = () => {
      if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: "hangup" }));
      if (localStream) localStream.getTracks().forEach((t) => t.stop());
      if (pc) pc.close();
      location.href = "/r/" + encodeURIComponent(room) + "/";
    };
  }

  (async () => {
    await startMedia();
    connectSignal();
  })();
})();
