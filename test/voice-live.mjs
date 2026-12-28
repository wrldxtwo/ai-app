// Talks to the real app. The app's own English voice says a few commands into a pretend microphone,
// and this checks what the app heard, did and said back. Nothing is played aloud. Run: node test/voice-live.mjs
// The first run downloads the voice parts (about 155 MB) and keeps them in the temp folder. APP can point at a built Homebase.exe.
import { _electron } from "playwright-core";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { bunzip, untar } from "../lib/unpack.js";
import { DEFAULT_SPANISH, ENGLISH, TALK, VoicePack } from "../lib/voice-pack.js";

const kept = path.join(os.tmpdir(), "homebase-voice-parts");
const pack = new VoicePack({ dir: kept, unpack: async (file, dir) => untar(bunzip(fs.readFileSync(file)), dir) });
await pack.ensure([...TALK, DEFAULT_SPANISH]);

const { OfflineTts } = createRequire(import.meta.url)("sherpa-onnx-node");
const at = (f) => path.join(kept, ENGLISH, f);
const tts = new OfflineTts({ model: { vits: { model: at(`${ENGLISH}.onnx`), tokens: at("tokens.txt"), dataDir: at("espeak-ng-data") }, numThreads: 2, provider: "cpu" }, maxNumSentences: 1 });
const RATE = 22050;
const silence = (s) => new Float32Array(RATE * s);
const LINES = [["I think it might rain later today.", 3], ["Jarvis, open my calendar.", 6], ["Jarvis, remind me to call the landlord tomorrow.", 7], ["Jarvis, how do you say thank you in Spanish?", 8]];
const sound = [silence(4)];
for (const [text, wait] of LINES) sound.push(tts.generate({ text, sid: 0, speed: 1, enableExternalBuffer: false }).samples, silence(wait));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hb-voice-"));
const wav = path.join(dir, "said.wav");
const pcm = Buffer.concat(sound.map((s) => Buffer.from(Int16Array.from(s, (v) => Math.max(-1, Math.min(1, v)) * 32767).buffer)));
const head = Buffer.alloc(44);
head.write("RIFF", 0); head.writeUInt32LE(36 + pcm.length, 4); head.write("WAVEfmt ", 8);
head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(RATE, 24);
head.writeUInt32LE(RATE * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write("data", 36); head.writeUInt32LE(pcm.length, 40);
fs.writeFileSync(wav, Buffer.concat([head, pcm]));

fs.cpSync(kept, path.join(dir, "voices"), { recursive: true });
// Without this, a built copy would set itself to open with Windows.
fs.mkdirSync(path.join(dir, "data"));
fs.writeFileSync(path.join(dir, "data", "state.json"), JSON.stringify({ settings: { startupSet: true } }));
const args = [`--user-data-dir=${dir}`, "--mute-audio", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-audio-capture=${wav}%noloop`];
const app = await _electron.launch(process.env.APP ? { executablePath: process.env.APP, args } : { args: [".", ...args] });
await app.firstWindow();
while (app.windows().length < 2) await new Promise((r) => setTimeout(r, 100));
const page = app.windows().find((w) => w.url().endsWith("index.html"));
const hud = app.windows().find((w) => w.url().endsWith("hud.html"));
const problems = [];
for (const p of [page, hud]) p.on("pageerror", (e) => problems.push(String(e))).on("console", (c) => ["error", "warning"].includes(c.type()) && problems.push(c.text()));
app.process().stderr.on("data", (d) => /Voice:/.test(d) && problems.push(String(d)));
await page.waitForSelector(".home");
await hud.evaluate(() => {
  window.said = [];
  api.onAudio((a) => said.push({ seconds: +(a.samples.length / a.rate).toFixed(2), loudest: +a.samples.reduce((m, v) => Math.max(m, Math.abs(v)), 0).toFixed(2) }));
});
const seen = [];
await page.exposeFunction("saw", (x) => seen.push(x));
await page.evaluate(() => {
  let last = "";
  api.onState((s) => {
    const now = JSON.stringify([s.voice.state, s.voice.heard]);
    if (now !== last) saw({ state: s.voice.state, heard: s.voice.heard, tab });
    last = now;
  });
  api.call("voiceSet", { on: true });
});
await page.waitForTimeout(sound.reduce((n, s) => n + s.length, 0) / RATE * 1000 + 9000);
const end = await page.evaluate(() => ({ tab, tasks: S.tasks.map((t) => [t.text, t.due]), voice: { on: S.voice.on, state: S.voice.state, problem: S.voice.problem }, shown: document.querySelector(".stage .es")?.textContent }));
const said = await hud.evaluate(() => said);
await app.close().catch(() => {});

console.log(JSON.stringify({ seen, said, end, problems }, null, 1));
const checks = {
  "ignored talk that was not for it": !seen.some((x) => /rain/i.test(x.heard)),
  "opened the calendar": seen.some((x) => x.tab === "calendar"),
  "added the task": end.tasks.some(([text, due]) => /landlord/i.test(text) && due),
  "answered aloud": said.length >= 3 && said.every((s) => s.loudest > 0.05),
  "still listening": end.voice.on && !end.voice.problem,
};
for (const [name, ok] of Object.entries(checks)) console.log(ok ? "ok  " : "FAIL", name);
fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
process.exit(Object.values(checks).every(Boolean) ? 0 : 1);
