// Clicks through the phone version with stand-ins for Claude, the database and the accounts. Needs Playwright.
// node tools/build-phone.mjs && node test/phone.mjs   Pictures go to shots/phone.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const { chromium, devices } = createRequire(import.meta.url)("playwright");

const root = path.resolve("dist/phone");
const shots = path.resolve("shots/phone");
fs.mkdirSync(shots, { recursive: true });
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".mp4": "video/mp4", ".json": "application/json", ".woff2": "font/woff2" };
const server = http.createServer((q, r) => {
  const f = path.join(root, new URL(q.url, "http://x").pathname.replace(/\/$/, "/index.html"));
  if (!f.startsWith(root) || !fs.existsSync(f)) return r.writeHead(404).end();
  r.writeHead(200, { "Content-Type": types[path.extname(f)] });
  fs.createReadStream(f).pipe(r);
}).listen(0);
const url = `http://127.0.0.1:${server.address().port}/`;

/** Runs in the page before anything else. */
function standIn() {
  const kept = JSON.parse(sessionStorage.kept ?? "{}");
  const watchers = [];
  const under = (c) => Object.keys(kept).filter((k) => k.startsWith(`${c}/`) && !k.slice(c.length + 1).includes("/")).map((k) => ({ id: k.slice(c.length + 1), data: () => Object.freeze(structuredClone(kept[k])) }));
  const tell = () => { sessionStorage.kept = JSON.stringify(kept); watchers.forEach((w) => w()); };
  const db = {
    collection: (c) => {
      if (c.split("/").length % 2 === 0) throw new Error(`Not a collection: ${c}`);
      const q = { orderBy: () => q, limit: () => q, onSnapshot: (f) => { const w = () => f({ docs: under(c), metadata: { fromCache: false } }); watchers.push(w); setTimeout(w, 30); } };
      return q;
    },
    doc: (p) => {
      if (p.split("/").length % 2) throw new Error(`Not a document: ${p}`);
      return { set: async (d) => { kept[p] = d; tell(); }, delete: async () => { delete kept[p]; tell(); } };
    },
  };
  window.asked = [];
  const sample = async (input, opts = {}) => {
    window.asked.push({ input, web: opts.webSearch, tools: opts.tools?.map((t) => t.name) });
    await new Promise((r) => setTimeout(r, 150));
    const words = typeof input === "string" ? input : input.at(-1).content;
    const use = async (name, args) => { try { return await opts.tools.find((t) => t.name === name).execute(args); } catch (e) { return `ERROR ${e.message}`; } };
    let text = "Start with **Post episode 1**, since it is due today.";
    if (opts.webSearch) return { text: "# Result\nHeat pumps cost less to run.\n- One\n- Two", sources: [{ url: "https://example.com/a", title: "<b>A</b> source" }, { url: "javascript:alert(1)", title: "bad" }] };
    if (words.includes("<helper_report>")) text = "The research is back: heat pumps cost less to run.";
    else if (/heat pumps/.test(words)) { await use("start_job", { helper: "research", title: "Compare heat pumps", instructions: "Compare" }); text = "I asked Research to compare them."; }
    else if (/add milk/.test(words)) { await use("add_task", { text: "Buy milk", due: "" }); text = "Added."; }
    else if (/calendar/.test(words)) { text = JSON.stringify(await use("list_events", {})).slice(0, 200) + " / " + await use("start_job", { helper: "research", title: "x", instructions: "x" }); }
    else if (/fail/.test(words)) throw { code: "rate_limited" };
    opts.onText?.({ text, delta: text });
    return { text };
  };
  sample.limits = async () => ({ webSearch: true });
  sample.json = async () => [];
  const at = (day, hour) => { const d = new Date(); d.setDate(d.getDate() + day); d.setHours(hour, 0, 0, 0); return d.toISOString(); };
  const mcp = { callTool: async (server, tool, input) => {
    if (tool === "list_events") return { payload: { events: [{ summary: "Coffee with Jordan", start: { dateTime: at(0, 23) }, end: { dateTime: at(1, 0) } }, { summary: "<img src=x onerror=window.bad=1>", location: "Main St", start: { dateTime: at(1, 9) }, end: { dateTime: at(1, 10) } }] } };
    if (tool === "search_threads") return { payload: { threads: [{ id: "t1", messages: [{ subject: "Your invoice", snippet: "Here is the invoice you asked for last week", sender: "sam@example.com", date: at(0, 0), labelIds: ["UNREAD"], addressDisplayNames: [{ displayName: "Sam", emailAddress: "sam@example.com" }] }] }] } };
    if (tool === "get_thread") return { payload: { messages: [{ sender: "sam@example.com", date: at(0, 0), plaintextBody: "Hello,\n<script>window.bad=1</script>\nSam" }] } };
    throw new Error(`${server} ${tool} ${JSON.stringify(input)}`);
  } };
  window.said = [];
  const tts = { speak: async (t, o) => { window.said.push([t, o.language]); await new Promise((r) => setTimeout(r, 900)); }, stop() {} };
  const all = { db, sample, mcp, tts, user: { id: async () => "me" } };
  if (!location.search.includes("alone")) window.claude = { use: async (n) => all[n] ?? null };
}

const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const { defaultBrowserType: _, ...phone } = devices["iPhone 15"];
const context = await browser.newContext(phone);
await context.addInitScript(standIn);
const page = await context.newPage();
page.setDefaultTimeout(6000);
const errors = [];
page.on("pageerror", (e) => errors.push(String(e.stack)));
page.on("console", (m) => ["error", "warning"].includes(m.type()) && !/GL Driver|GPU stall/.test(m.text()) && errors.push(m.text()));
const shot = (name) => page.screenshot({ path: path.join(shots, `${name}.png`) });
const tab = (name) => page.locator("nav button", { hasText: name }).tap();
const ask = async (text) => { await page.fill("#ask", text); await page.getByLabel("Send", { exact: true }).tap(); };
const noSideways = async (where) => assert.ok(await page.evaluate(() => [document.documentElement, document.getElementById("view"), document.getElementById("over")].every((e) => e.scrollWidth <= e.clientWidth)), `${where} scrolls sideways`);

try {
  await page.goto(url);
  await page.getByText("Coffee with Jordan").waitFor();
  await page.waitForTimeout(2600);
  await shot("home");
  await noSideways("Home");

  await tab("Tasks");
  for (const [text, day] of [["Post episode 1", "Today"], ["Order a microphone for the studio with a boom arm", "No date"]]) {
    await page.fill("#new-task", text);
    await page.getByRole("button", { name: day }).first().tap();
    await page.getByRole("button", { name: "Add", exact: true }).tap();
  }
  await page.locator(".tick").nth(1).tap();
  await page.getByText("Done (1)").waitFor();
  await page.getByRole("button", { name: "Post episode 1" }).tap();
  await page.getByRole("button", { name: "Delete" }).tap();
  await page.getByRole("button", { name: "Undo" }).tap();
  await page.getByRole("button", { name: "Post episode 1" }).waitFor();
  await shot("tasks");
  await noSideways("Tasks");

  await tab("Home");
  await ask("add milk to my list");
  await page.locator(".msg.agent", { hasText: "Added." }).waitFor();
  await page.locator(".fact.tr", { hasText: "2 open" }).waitFor();
  await ask("compare heat pumps");
  await page.getByText("The research is back").waitFor({ timeout: 8000 });
  await page.waitForTimeout(600);
  await shot("chat");
  assert.ok((await page.evaluate(() => window.said)).some(([t]) => t.startsWith("The research")), "answers are spoken");
  await ask("what is on my calendar");
  await page.locator(".msg.agent", { hasText: "has not allowed this" }).waitFor();
  await page.getByLabel("Settings").tap();
  await page.locator("#set-accounts").tap();
  await page.getByRole("button", { name: "violet" }).tap();
  await shot("settings");
  await noSideways("Settings");
  await page.getByLabel("Close").tap();
  await ask("what is on my calendar");
  await page.locator(".msg.agent", { hasText: "Not after looking" }).waitFor();
  await ask("fail please");
  await page.getByText("reached your Claude limit").waitFor();
  assert.ok(await page.getByRole("button", { name: "Try again" }).isVisible());

  await page.locator(".link", { hasText: "Compare heat pumps" }).tap();
  await page.locator("#over details[open] p", { hasText: "Heat pumps cost" }).waitFor();
  assert.equal(await page.locator("#over details[open] a").count(), 1, "only https sources are links");
  await shot("helpers");
  await page.getByLabel("Close").tap();

  await tab("Day");
  await page.getByText("Tomorrow").waitFor();
  await shot("calendar");
  await page.getByRole("button", { name: "Email" }).tap();
  await shot("email");
  await noSideways("Email");
  await page.getByText("Your invoice").tap();
  await page.getByText("window.bad=1").waitFor();
  await page.getByLabel("Close").tap();

  await tab("Spanish");
  await page.getByText("Learning (5)").waitFor();
  await page.getByRole("button", { name: "Slowly" }).tap();
  await page.getByRole("button", { name: "I know it" }).first().tap();
  await page.getByText("Learning (4)").waitFor();
  await shot("spanish");
  await noSideways("Spanish");

  await tab("Videos");
  if (fs.existsSync(path.join(root, "videos/videos.json"))) {
    await page.locator(".video img").first().waitFor();
    await page.waitForTimeout(500);
    await shot("videos");
    await page.locator(".video").first().tap();
    await page.locator("#over video").waitFor({ timeout: 20000 });
    await page.getByLabel("Close").tap();
  }

  await page.reload();
  await page.locator(".msg.agent", { hasText: "Added." }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "violet", "settings are kept");
  await tab("Tasks");
  await page.getByText("Buy milk").waitFor();
  assert.equal(await page.evaluate(() => window.bad), undefined, "text from others never runs");
  assert.deepEqual(errors, []);

  await page.goto(`${url}?alone`);
  await page.getByText("nothing you change is saved").waitFor();
  await page.setViewportSize({ width: 360, height: 640 });
  await page.waitForTimeout(300);
  await noSideways("A small phone");
  await shot("small");
  console.log("The phone version works.");
} catch (err) {
  await shot("failed");
  console.error(errors.join("\n"));
  console.error(err);
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
