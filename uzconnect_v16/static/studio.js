(async function () {
  const $ = (i) => document.getElementById(i), go = $("go");
  let fx, rec;
  try {
    fx = await UCFX(await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }, audio: true }), { tall: true });
  } catch (e) { return alert("Kamera va mikrofonga ruxsat bering"); }
  $("v").srcObject = fx.stream; $("v").play();
  let facing = "user";
  $("flip").onclick = async () => {
    const next = facing === "user" ? "environment" : "user";
    try { await fx.flip(next); facing = next; } catch (e) { alert("Kamera almashmadi"); }
  };
  $("snap").onclick = () => {
    const c = document.createElement("canvas"), v = $("v"); c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext("2d").drawImage(v, 0, 0);
    c.toBlob(async (b) => {
      const fd = new FormData(); fd.append("media", b, "rasm.jpg"); fd.append("caption", $("cap").value);
      const r = await fetch("/story/upload/", { method: "POST", headers: { "X-CSRFToken": CSRF }, body: fd });
      const j = await r.json().catch(() => ({}));
      alert(r.ok ? "Hikoya joylandi" : j.error || "Joylanmadi");
    }, "image/jpeg", 0.92);
  };
  go.onclick = async () => {
    if (rec) return rec.stop();
    const ac = new AudioContext(), out = ac.createMediaStreamDestination(), parts = [];
    await ac.resume();
    ac.createMediaStreamSource(new MediaStream(fx.stream.getAudioTracks())).connect(out);
    let song;
    if ($("music").files[0]) {
      song = ac.createBufferSource(); song.buffer = await ac.decodeAudioData(await $("music").files[0].arrayBuffer());
      song.connect(out); song.connect(ac.destination); song.start();
    }
    rec = new MediaRecorder(new MediaStream([...fx.stream.getVideoTracks(), ...(song ? out.stream : fx.stream).getAudioTracks()]),
      Object.assign({ videoBitsPerSecond: 5000000 }, MediaRecorder.isTypeSupported("video/mp4;codecs=avc1,mp4a.40.2") ? { mimeType: "video/mp4;codecs=avc1,mp4a.40.2" } : {}));
    rec.ondataavailable = (e) => parts.push(e.data);
    rec.onstop = async () => {
      if (song) song.stop(); go.disabled = true; go.textContent = "Joylanmoqda…";
      const type = rec.mimeType.split(";")[0], fd = new FormData();
      fd.append("video", new Blob(parts, { type }), "video." + type.split("/")[1]); fd.append("caption", $("cap").value);
      const r = await fetch("/video/upload/", { method: "POST", headers: { "X-CSRFToken": CSRF }, body: fd });
      if (r.ok) location.href = "/feed/"; else { alert("Video joylanmadi"); location.reload(); }
    };
    rec.start(); go.textContent = "To‘xtatish va joylash";
    setTimeout(() => rec.state === "recording" && rec.stop(), 60000);
  };
})();
