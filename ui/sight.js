"use strict";
/** The camera and the computer's own sound. Both live in the ring's window, next to the microphone. */
const Sight = (() => {
  let pc = null; // the computer's sound: { stream, ctx }
  let wanted = false;

  /** Opens the camera, takes one picture and closes it again. */
  async function photo(id) {
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } } });
      const video = document.createElement("video");
      Object.assign(video, { muted: true, srcObject: stream });
      await Promise.race([video.play(), new Promise((r) => setTimeout(r, 5000))]); // a camera that delivers nothing never starts
      // Until a camera delivers, the video is a blank dot of 2 by 2.
      for (let i = 0; video.videoWidth < 16 && i < 50; i++) await new Promise((r) => setTimeout(r, 100));
      if (video.videoWidth < 16) throw new Error("The camera gave no picture.");
      await new Promise((r) => setTimeout(r, 900)); // cameras start dark and need a moment to adjust
      const c = document.createElement("canvas");
      Object.assign(c, { width: video.videoWidth, height: video.videoHeight });
      c.getContext("2d").drawImage(video, 0, 0);
      api.call("photo", id, c.toDataURL("image/jpeg", 0.85));
    } catch (err) {
      console.warn("Camera:", err);
      api.call("photo", id, null);
    } finally {
      stream?.getTracks().forEach((t) => t.stop());
    }
  }

  async function listen(on) {
    if (on === wanted) return;
    wanted = on;
    if (!on) return close();
    try {
      // Windows hands over sound only together with a picture, so the picture is dropped at once.
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      stream.getVideoTracks().forEach((t) => t.stop());
      const ctx = new AudioContext({ sampleRate: 16000 });
      pc = { stream, ctx };
      if (!wanted) return close();
      const [track] = stream.getAudioTracks();
      if (!track) throw new Error("There was no sound to open.");
      await ctx.audioWorklet.addModule("mic-worklet.js");
      const node = new AudioWorkletNode(ctx, "mic");
      node.port.onmessage = ({ data }) => api.pcSound(data);
      ctx.createMediaStreamSource(new MediaStream([track])).connect(node).connect(new GainNode(ctx, { gain: 0 })).connect(ctx.destination);
      track.addEventListener("ended", () => wanted && lost());
      api.call("pcSoundOpen", true);
    } catch (err) {
      console.warn("Computer sound:", err);
      lost();
    }
  }
  function close() {
    pc?.stream.getTracks().forEach((t) => t.stop());
    pc?.ctx.close();
    pc = null;
  }
  function lost() {
    wanted = false;
    close();
    api.call("pcSoundOpen", false);
  }
  return { photo, listen };
})();
