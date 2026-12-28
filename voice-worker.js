/** Runs beside the app so that listening and speaking never freeze it. Talks to main.js through messages. */
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { bunzip, untar } from "./lib/unpack.js";

const port = /** @type {any} */ (process).parentPort;
const sherpa = () => createRequire(import.meta.url)("sherpa-onnx-node");
const WINDOW = 512; // samples the speech detector takes at a time
const RATE = 16000;

const voices = new Map();
let ears = null;
let rest = new Float32Array(0);
let speaking = false;

function openEars(dir) {
  const { Vad, OfflineRecognizer } = sherpa();
  const at = (...p) => path.join(dir, ...p);
  ears = {
    vad: new Vad({
      sileroVad: { model: at("vad", "silero_vad.onnx"), threshold: 0.5, minSilenceDuration: 0.55, minSpeechDuration: 0.25, windowSize: WINDOW, maxSpeechDuration: 14 },
      sampleRate: RATE, numThreads: 1, debug: false,
    }, 30),
    words: new OfflineRecognizer({
      featConfig: { sampleRate: RATE, featureDim: 80 },
      modelConfig: {
        moonshine: { encoder: at("listen", "encoder_model.ort"), mergedDecoder: at("listen", "decoder_model_merged.ort") },
        tokens: at("listen", "tokens.txt"), numThreads: 2, provider: "cpu", debug: false,
      },
    }),
  };
}

function hear(samples) {
  if (!ears) return;
  const all = new Float32Array(rest.length + samples.length);
  all.set(rest);
  all.set(samples, rest.length);
  let i = 0;
  for (; i + WINDOW <= all.length; i += WINDOW) ears.vad.acceptWaveform(all.slice(i, i + WINDOW));
  rest = all.slice(i);
  const now = ears.vad.isDetected();
  if (now !== speaking) {
    speaking = now;
    port.postMessage({ type: "speech", on: now });
  }
  while (!ears.vad.isEmpty()) {
    // Electron can't share memory with the recognizer, so pieces are copied (the `false`).
    const piece = ears.vad.front(false).samples;
    ears.vad.pop();
    const stream = ears.words.createStream();
    stream.acceptWaveform({ sampleRate: RATE, samples: piece });
    ears.words.decode(stream);
    port.postMessage({ type: "heard", text: ears.words.getResult(stream).text.trim() });
  }
}

function say({ id, dir, model, text, speed }) {
  let v = voices.get(dir);
  if (!v) {
    const { OfflineTts } = sherpa();
    v = new OfflineTts({
      model: { vits: { model: path.join(dir, model), tokens: path.join(dir, "tokens.txt"), dataDir: path.join(dir, "espeak-ng-data") }, numThreads: 2, provider: "cpu", debug: false },
      maxNumSentences: 1,
    });
    voices.set(dir, v);
  }
  const { samples, sampleRate } = v.generate({ text, sid: 0, speed, enableExternalBuffer: false });
  port.postMessage({ type: "audio", id, samples, rate: sampleRate });
}

const jobs = {
  unpack: ({ file, dir }) => untar(bunzip(fs.readFileSync(file)), dir),
  open: ({ dir }) => ears ?? openEars(dir),
  close: () => {
    ears = null;
    speaking = false;
    rest = new Float32Array(0);
  },
  hear: ({ samples }) => hear(samples),
  say,
};

port.on("message", ({ data }) => {
  try {
    jobs[data.type](data);
    if (data.reply) port.postMessage({ type: "done", reply: data.reply });
  } catch (err) {
    port.postMessage({ type: "problem", reply: data.reply, id: data.id, text: err.message });
  }
});
