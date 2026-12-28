// Checks in the real app that Homebase can take a picture of the screen, use a (pretend) camera and open the computer's sound.
// Claude is a stand-in, and pictures are only measured, never saved or sent anywhere. Run: node test/senses-live.mjs
// Opening the sound needs the voice parts, which voice-live.mjs has already put in the temp folder.
import { _electron } from "playwright-core";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isMain, mockClaude, text, use } from "./mock-claude.js";

const pictures = [];
const api = await mockClaude((b) => {
  if (!isMain(b)) {
    const jpeg = Buffer.from(b.messages[0].content[0].source.data, "base64");
    pictures.push({ bytes: jpeg.length, jpeg: jpeg.subarray(0, 2).toString("hex") === "ffd8" });
    return [text("Seen.")];
  }
  const last = JSON.stringify(b.messages.at(-1));
  if (last.includes("tool_result")) return [text(last.includes("Seen.") ? "Looked." : `Could not look: ${last.slice(0, 400)}`)];
  return [use(last.includes("camera") ? "look_through_camera" : "look_at_screen", { question: "What is this?" })];
});
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hb-senses-"));
const kept = path.join(os.tmpdir(), "homebase-voice-parts");
if (fs.existsSync(kept)) fs.cpSync(kept, path.join(dir, "voices"), { recursive: true });
const app = await _electron.launch({
  args: [".", `--user-data-dir=${dir}`, "--mute-audio", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
  env: { ...process.env, ANTHROPIC_BASE_URL: api.url },
});
await app.firstWindow();
while (app.windows().length < 2) await new Promise((r) => setTimeout(r, 100));
const page = app.windows().find((w) => w.url().endsWith("index.html"));
const problems = [];
for (const p of app.windows()) p.on("pageerror", (e) => problems.push(String(e))).on("console", (c) => ["error", "warning"].includes(c.type()) && problems.push(c.text()));
await page.waitForSelector(".home");
const call = (...a) => page.evaluate((x) => api.call(...x).then((v) => v ?? null, (e) => `ERROR ${e.message}`), a);
const until = (fn, ms) => page.waitForFunction(fn, null, { timeout: ms }).then(() => true, () => false);
await call("saveKey", "test");
const answer = async (q, n) => {
  await call("send", q);
  await page.waitForFunction((k) => !S.mainBusy && S.chat.filter((m) => m.who === "main").length >= k, n, { timeout: 40000 }).catch(() => {});
  return page.evaluate(() => S.chat.filter((m) => m.who === "main").at(-1)?.text);
};
const off = await answer("Look at my screen", 1);
await call("sensesSet", { screen: true, camera: true, sound: true });
const seen = await answer("Look at my screen", 2);
const camera = await answer("Look through my camera", 3);
const hearing = await until(() => S.senses.hearing, 20000);
const sound = await page.evaluate(() => S.senses);
await call("sensesSet", { sound: false });
const quiet = await until(() => !S.senses.hearing, 5000);
await app.close().catch(() => {});
api.close();
const saved = fs.readdirSync(path.join(dir, "data")).map((f) => fs.readFileSync(path.join(dir, "data", f), "utf8")).join("");

console.log(JSON.stringify({ off, seen, camera, sound, pictures, problems }, null, 1));
const checks = {
  "refuses while it is off": /Could not look/.test(off) && /Eyes and ears/.test(off),
  "sees the screen": seen === "Looked." && pictures[0]?.jpeg && pictures[0].bytes > 5000,
  // The pretend camera delivers nothing on some computers. A blank picture must then never reach Claude.
  "sees through the camera, or says it can't": camera === "Looked." ? pictures[1]?.bytes > 5000 : /camera could not be used/.test(camera) && pictures.length === 1,
  "opens the computer's sound": hearing,
  "closes it again": quiet,
  "keeps no picture": !/\/9j\/4AAQ/.test(saved),
};
for (const [name, ok] of Object.entries(checks)) console.log(ok ? "ok  " : "FAIL", name);
fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
process.exit(Object.values(checks).every(Boolean) ? 0 : 1);
