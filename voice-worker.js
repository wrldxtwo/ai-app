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
let words = null; // turns speech into text, shared by everything listened to
const ears = new Map(); // "mic" or "pc" -> { vad, rest, speaking }

function openEars(dir, source) {
  const { Vad, OfflineRecognizer } = sherpa();
  const at = (...p) => path.join(dir, ...p);
  ears.set(source, {
    rest: new Float32Array(0),
    speaking: false,
    vad: new Vad({
      sileroVad: { model: at("vad", "silero_vad.onnx"), threshold: 0.5, minSilenceDuration: 0.55, minSpeechDuration: 0.25, windowSize: WINDOW, maxSpeechDuration: 14 },
      sampleRate: RATE, numThreads: 1, debug: false,
    }, 30),
  });
  words ??= new OfflineRecognizer({
    featConfig: { sampleRate: RATE, featureDim: 80 },
    modelConfig: {
      moonshine: { encoder: at("listen", "encoder_model.ort"), mergedDecoder: at("listen", "decoder_model_merged.ort") },
      tokens: at("listen", "tokens.txt"), numThreads: 2, provider: "cpu", debug: false,
    },
  });
}

function hear(samples, source) {
  const ear = ears.get(source);
  if (!ear) return;
  const all = new Float32Array(ear.rest.length + samples.length);
  all.set(ear.rest);
  all.set(samples, ear.rest.length);
  let i = 0;
  for (; i + WINDOW <= all.length; i += WINDOW) ear.vad.acceptWaveform(all.slice(i, i + WINDOW));
  ear.rest = all.slice(i);
  const now = ear.vad.isDetected();
  if (now !== ear.speaking) {
    ear.speaking = now;
    port.postMessage({ type: "speech", on: now, source });
  }
  write(ear, source);
}

function write(ear, source) {
  while (!ear.vad.isEmpty()) {
    // Electron can't share memory with the recognizer, so pieces are copied (the `false`).
    const piece = ear.vad.front(false).samples;
    ear.vad.pop();
    const stream = words.createStream();
    stream.acceptWaveform({ sampleRate: RATE, samples: piece });
    words.decode(stream);
    port.postMessage({ type: "heard", source, text: words.getResult(stream).text.trim() });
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
  open: ({ dir, source }) => ears.has(source) || openEars(dir, source),
  close: ({ source }) => {
    ears.delete(source);
    if (!ears.size) words = null;
  },
  /** Writes down what was being said without waiting for a pause. */
  flush: ({ source }) => {
    const ear = ears.get(source);
    if (ear) {
      ear.vad.flush();
      write(ear, source);
      ear.speaking = false;
    }
    port.postMessage({ type: "flushed", source });
  },
  hear: ({ samples, source }) => hear(samples, source),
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
