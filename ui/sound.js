"use strict";
/** The microphone and the speakers. The microphone is only open while voice is on. */
const Sound = (() => {
  let mic = null; // { stream, ctx }
  let wanted = false;
  let out = null;
  let ear = null;
  let next = 0;
  const playing = new Map();
  let onLevel = () => {};
  const rms = (a) => Math.sqrt(a.reduce((sum, v) => sum + v * v, 0) / a.length);

  async function listen(on) {
    if (on === wanted) return;
    wanted = on;
    if (!on) return close();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
      const ctx = new AudioContext({ sampleRate: 16000 });
      mic = { stream, ctx };
      if (!wanted) return close();
      await ctx.audioWorklet.addModule("mic-worklet.js");
      const node = new AudioWorkletNode(ctx, "mic");
      const silent = new GainNode(ctx, { gain: 0 });
      node.port.onmessage = ({ data }) => {
        api.mic(data);
        if (!playing.size) onLevel(Math.min(1, rms(data) * 9));
      };
      ctx.createMediaStreamSource(stream).connect(node).connect(silent).connect(ctx.destination);
      stream.getAudioTracks()[0].addEventListener("ended", () => wanted && lost());
    } catch (err) {
      console.warn("Microphone:", err);
      lost();
    }
  }
  function close() {
    mic?.stream.getTracks().forEach((t) => t.stop());
    mic?.ctx.close();
    mic = null;
  }
  function lost() {
    wanted = false;
    close();
    api.call("micProblem");
  }

  function play({ id, samples, rate }) {
    if (!out) {
      out = new AudioContext();
      ear = new AnalyserNode(out, { fftSize: 1024 });
      ear.connect(out.destination);
    }
    if (!samples.length) return api.call("voicePlayed", id);
    const buffer = out.createBuffer(1, samples.length, rate);
    buffer.copyToChannel(samples, 0);
    const node = new AudioBufferSourceNode(out, { buffer });
    // Some voices are recorded much quieter than others, so each piece is brought to about the same level.
    const peak = samples.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    node.connect(new GainNode(out, { gain: Math.min(4, 0.7 / Math.max(peak, 0.01)) })).connect(ear);
    next = Math.max(next, out.currentTime + 0.04);
    node.start(next);
    next += buffer.duration + 0.18; // a breath between pieces
    if (!playing.size) meter();
    playing.set(id, node);
    node.onended = () => playing.delete(id) && api.call("voicePlayed", id);
  }
  function meter() {
    const wave = new Float32Array(ear.fftSize);
    const t = setInterval(() => {
      if (!playing.size) return clearInterval(t);
      ear.getFloatTimeDomainData(wave);
      onLevel(Math.min(1, rms(wave) * 5));
    }, 40);
  }
  function hush() {
    const nodes = [...playing.values()];
    playing.clear();
    for (const n of nodes) n.stop();
    next = 0;
  }
  return { listen, play, hush, set onLevel(fn) { onLevel = fn; } };
})();
