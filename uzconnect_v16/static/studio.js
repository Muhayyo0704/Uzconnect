(async function () {
  const $ = (i) => document.getElementById(i), go = $("go");
  let fx, rec;
  try {
    fx = await UCFX(await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: true }));
  } catch (e) { return alert("Kamera va mikrofonga ruxsat bering"); }
  $("v").srcObject = fx.stream; $("v").play();
  go.onclick = async () => {
    if (rec) return rec.stop();
    const ac = new AudioContext(), out = ac.createMediaStreamDestination(), parts = [];
    ac.createMediaStreamSource(new MediaStream(fx.stream.getAudioTracks())).connect(out);
    let song;
    if ($("music").files[0]) {
      song = ac.createBufferSource(); song.buffer = await ac.decodeAudioData(await $("music").files[0].arrayBuffer());
      song.connect(out); song.connect(ac.destination); song.start();
    }
    rec = new MediaRecorder(new MediaStream([...fx.stream.getVideoTracks(), ...out.stream.getAudioTracks()]), { videoBitsPerSecond: 2500000 });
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
