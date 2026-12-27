// Drives the real app against the stand-in API and takes pictures. Run: xvfb-run node test/drive.mjs
import { _electron } from "playwright-core";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { isMain, mockClaude, text, use } from "./mock-claude.js";

const last = (b) => JSON.stringify(b.messages.at(-1));
const api = await mockClaude(async (b) => {
  await new Promise((r) => setTimeout(r, 900));
  if (isMain(b)) {
    if (last(b).includes("<helper_report")) return [text("Research is back. **Heat pumps** cut heating bills most in mild climates.\n\n| Type | Cost |\n|---|---|\n| Air | Lower |\n| Ground | Higher |\n\nSee [the guide](https://example.com/a).")];
    if (last(b).includes("tool_result")) return [text("I started Research on heat pumps. I'll tell you when it reports back.")];
    return [use("start_job", { agent: "research", title: "Heat pumps worth it?", instructions: "x" }), use("add_task", { text: "Call the landlord", due: "2026-12-20" })];
  }
  if (last(b).includes("tool_result")) { await new Promise((r) => setTimeout(r, 4000)); return [text("## Result\nYes, in mild climates.\n\n1. Air source\n2. Ground source")]; }
  return [use("update_progress", { text: "Comparing three sources" })];
});
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hb-app-"));
const data = path.join(dir, "data");
fs.mkdirSync(data);
const m = new Date().toISOString().slice(0, 7);
fs.writeFileSync(path.join(data, "state.json"), JSON.stringify({ settings: { videoFolders: [path.resolve("videos")] }, tasks: [{ id: "t1", text: "Post Nine Towns episode 1", done: false, due: new Date().toISOString().slice(0, 10), createdAt: 1 }, { id: "t2", text: "Buy a microphone", done: true, doneAt: 5, createdAt: 2 }] }));
const day = (n) => { const d = new Date(Date.now() + n * 864e5); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const ev = (n, title, hour, where = "") => ({ id: title, title, where, day: day(n), start: +new Date(`${day(n)}T${hour}`), end: +new Date(`${day(n)}T23:59`), allDay: false });
const now = Date.now() + 1e7; // later than now, so the app does not try to refresh these samples
if (!process.env.EMPTY) fs.writeFileSync(path.join(data, "accounts.json"), JSON.stringify({
  calendars: [{ id: "c", name: "Personal", at: now, events: [ev(0, "Dentist", "14:30", "12 Main St"), ev(1, "Film the car meet", "10:00"), ev(4, "Rent due", "09:00")] }],
  mail: [{ id: "m", address: "sample@gmail.com", service: "Gmail", site: "https://mail.google.com/", at: now, messages: [{ uid: 2, from: "Sample Shop", address: "a@b.c", subject: "Your order is on the way", at: Date.now() - 6e5, unread: true }, { uid: 1, from: "Jordan", address: "j@b.c", subject: "Saturday plans", at: Date.now() - 9e7, unread: false }] }],
  social: { at: now, accounts: [{ network: "Instagram", handle: "sample.cars", followers: 694, posts: 15, recent: [{ id: "1", at: Date.now() - 3e8, text: "Night shoot downtown", url: "https://www.instagram.com/p/x/", likes: 41, comments: 3, views: 1200 }] }, { network: "Instagram", handle: "sample.two", followers: 468, posts: 1, recent: [] }] },
}));
const web = http.createServer((_q, r) => r.setHeader("content-type", "text/html").end("<body style='background:#faf9f5'>Stand-in for claude.ai"));
await new Promise((r) => web.listen(0, "127.0.0.1", () => r()));
const standin = `http://127.0.0.1:${/** @type {any} */ (web.address()).port}/standin`;
const app = await _electron.launch({ args: [process.env.APP || ".", "--no-sandbox", ...(process.env.GL ?? "--disable-gpu --use-angle=swiftshader-webgl --enable-unsafe-swiftshader --in-process-gpu --force-prefers-reduced-motion").split(" "), `--user-data-dir=${dir}`, "--password-store=basic"], env: { ...process.env, ANTHROPIC_BASE_URL: api.url, HOMEBASE_CLAUDE_URL: standin } });
await app.firstWindow();
while (app.windows().length < 2) await new Promise((r) => setTimeout(r, 100));
const page = app.windows().find((w) => w.url().endsWith("index.html"));
const hud = app.windows().find((w) => w.url().endsWith("hud.html"));
// This Linux test machine has no keyring. Windows always has one.
await app.evaluate(({ safeStorage }) => {
  safeStorage.isEncryptionAvailable = () => true;
  safeStorage.encryptString = (s) => Buffer.from(s);
  safeStorage.decryptString = (b) => b.toString();
});
const errors = [];
hud.on("console", (c) => c.type() === "error" && errors.push("hud " + c.text()));
hud.on("pageerror", (e) => errors.push("hud " + e));
page.on("console", (c) => c.type() === "error" && errors.push(c.text()));
page.on("pageerror", (e) => errors.push(String(e)));

const shot = (n) => page.screenshot({ path: `shots/${n}.png`, omitBackground: true });
const tab = (n) => page.click(`nav button[title="${n}"]`);
const hudShot = (n) => hud.screenshot({ path: `shots/${n}.png`, omitBackground: true });
await page.waitForSelector(".home");
// Software drawing prepares the rain slowly the first time, so let it finish before taking pictures.
if (await page.waitForSelector("body.tokyo", { timeout: 30000 }).catch(() => null))
  await page.evaluate(() => { Rain.draw(); const g = document.getElementById("rain").getContext("webgl2"); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, new Uint8Array(4)); });
else console.log("No rain here: plain glass");
await shot("1-first-run");
await hudShot("0-ring");
await tab("Settings");
await page.fill("input[type=password]", "sk-test");
await shot("2-settings");
await page.click("text=Save key");
await page.waitForSelector("text=Remove key", { timeout: 8000 }).catch(async () => console.log("KEY:", await page.textContent("#toast")));
await tab("Home");
await page.fill("textarea", "Are heat pumps worth it? Also remind me to call the landlord.");
await page.keyboard.press("Enter");
await page.waitForSelector("text=I started Research", { timeout: 8000 });
await page.waitForTimeout(1200);
await shot("3-home-working");
await hudShot("3b-ring-working");
await tab("Research");
await page.click(".job summary");
await page.waitForTimeout(300);
await shot("4-research");
await tab("Home");
await page.waitForSelector("text=Research is back", { timeout: 15000 });
await page.waitForTimeout(300);
await shot("5-home-report");
await tab("Videos");
await page.waitForSelector(".video");
await page.waitForTimeout(3500);
await shot("6-videos");
await page.click(".video >> nth=0");
await page.waitForTimeout(3000);
console.log("playing at", await page.$eval(".player video", (v) => [v.currentTime, v.duration, v.error?.message]));
await page.$eval(".player video", (v) => { v.currentTime = 60; });
await page.waitForTimeout(1500);
console.log("after seek", await page.$eval(".player video", (v) => v.currentTime));
await shot("7-player");
await tab("Spanish");
await shot("8-spanish");
await page.click("text=Quiz me");
await page.click("text=I know this >> nth=0");
await page.waitForTimeout(300);
await shot("9-quiz");
await tab("Tasks");
await shot("10-tasks");
await tab("Money");
await page.waitForTimeout(400);
await shot("11-money-setup");
const csv = path.join(dir, "sample.csv");
fs.writeFileSync(csv, `Date,Description,Amount\n${m}-02,KROGER,-82.10\n${m}-03,NETFLIX,-15.49\n${m}-04,PAYROLL,1900\n${m}-05,STARBUCKS,-6.20\n${m}-08,SHELL GAS,-41\n${m}-09,AMAZON,-129.99`);
await app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, csv);
await page.click("text=Add statement file");
await page.waitForSelector(".budget");
await page.fill("[aria-label='Monthly budget for Shopping']", "100");
await page.keyboard.press("Tab");
await page.waitForTimeout(500);
await page.click("text=Allow");
await page.waitForTimeout(500);
await shot("12-money");
await tab("App ideas");
await shot("13-ideas");
const claudeView = () => app.evaluate(({ BrowserWindow }) => {
  const v = BrowserWindow.getAllWindows().find((w) => w.getTitle() === "Homebase").contentView.children.find((c) => c.webContents?.getURL().includes("standin"));
  return v ? { visible: v.getVisible(), box: v.getBounds() } : null;
});
await tab("Claude");
await page.waitForTimeout(1500);
console.log("claude tab", JSON.stringify(await claudeView()));
const inside = await app.evaluate(async ({ webContents }) => {
  const c = webContents.getAllWebContents().find((w) => w.getURL().includes("standin"));
  return [await c.executeJavaScript("typeof window.homebase"), await c.executeJavaScript("document.body.innerText")];
});
console.log("inside it:", inside);
await shot("19-Claude");
await tab("Tasks");
await page.waitForTimeout(200);
console.log("on another tab", JSON.stringify(await claudeView()));
for (const n of ["Calendar", "Email", "Social"]) {
  await tab(n);
  await page.waitForTimeout(200);
  await shot(`20-${n}`);
}
await hud.emulateMedia({ reducedMotion: "reduce" }); // the drifting ring never counts as still enough to click
await hud.click(".seg[data-id=pc]");
await page.waitForSelector(".gauge");
await page.waitForTimeout(7000);
await shot("14-pc");
await tab("Settings");
await page.click(".swatches [title=violet]");
await page.waitForTimeout(300);
await shot("15-settings");
await hudShot("15b-ring-violet");
const panel = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.getTitle() === "Homebase").getBounds());
const before = await panel();
await page.click("#controls button >> nth=1");
await page.waitForTimeout(300);
console.log("panel", before, "filled", await panel());
await page.click("#controls button >> nth=1");
await page.waitForTimeout(300);
console.log("panel back", await panel());
// Pull the bottom right corner. The test mouse isn't the system one, so its position is faked.
await app.evaluate(({ screen }) => { globalThis.cursor = { x: 0, y: 0 }; screen.getCursorScreenPoint = () => globalThis.cursor; });
await page.mouse.move(before.width - 15, before.height - 15);
await page.mouse.down();
await page.waitForTimeout(100);
await app.evaluate(() => { globalThis.cursor = { x: -120, y: -60 }; });
await page.waitForTimeout(200);
await page.mouse.up();
await page.waitForTimeout(100);
await app.evaluate(() => { globalThis.cursor = { x: 300, y: 300 }; });
await page.waitForTimeout(100);
console.log("panel after pulling its corner", await panel());
await page.$eval("[aria-label='See-through glass']", (el) => { el.value = 0; el.dispatchEvent(new Event("input")); });
await page.waitForTimeout(300);
await shot("17-solid");
await page.selectOption("[aria-label=Background]", "clear");
await page.waitForTimeout(400);
console.log("rain hidden with my desktop:", await page.$eval("#rain", (el) => el.hidden));
await shot("18-clear");
await page.selectOption("[aria-label=Background]", "tokyo");
await page.waitForTimeout(400);
console.log("rain back:", await page.$eval("#rain", (el) => !el.hidden));
const bounds = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.getTitle().includes("ring")).getBounds());
await hud.click(".shrink");
await hud.waitForSelector(".orb");
await hudShot("16-orb");
console.log("orb", await bounds());
await hud.mouse.move(48, 48);
await hud.mouse.wheel(0, -100);
await page.waitForTimeout(300);
console.log("orb after wheel", await bounds());
await hud.click(".core");
await hud.waitForSelector(".ring");
console.log("ring", await bounds());
console.log("errors:", errors);
await app.close().catch(() => {});
api.close();
process.exit(0);
