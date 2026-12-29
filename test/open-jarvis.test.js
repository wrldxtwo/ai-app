import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { OpenJarvis, recent } from "../lib/open-jarvis.js";

/** A stand-in for `jarvis serve`: the same address, password check and form of answer. What it says is in say.json. */
const FAKE = `#!${process.execPath}
const http = require("node:http"), fs = require("node:fs"), path = require("node:path");
const home = process.env.OPENJARVIS_HOME, args = process.argv;
fs.writeFileSync(path.join(home, "env.json"), JSON.stringify(process.env));
const seen = path.join(home, "seen.jsonl");
http.createServer(async (q, r) => {
  if (q.headers.authorization !== "Bearer " + process.env.OPENJARVIS_API_KEY) return r.writeHead(401).end("{}");
  if (q.method === "GET") return r.end(JSON.stringify({ data: [{ id: "qwen3.5:9b" }, { id: "big:cloud" }, { id: "nvidia/online", owned_by: "nim" }, { id: "small:2b" }] }));
  let raw = ""; for await (const c of q) raw += c;
  const body = JSON.parse(raw);
  fs.appendFileSync(seen, raw + "\\n");
  const all = JSON.parse(fs.readFileSync(path.join(home, "say.json")));
  const say = all[fs.readFileSync(seen, "utf8").trim().split("\\n").length - 1];
  if (say === "hang") return;
  if (!body.stream) return r.end(JSON.stringify({ choices: [{ message: { content: say.text } }] }));
  const send = (delta, finish_reason = null) => r.write("data: " + JSON.stringify({ choices: [{ delta, finish_reason }] }) + "\\n\\n");
  send({ role: "assistant" });
  if (say.error) { send({ content: "\\n\\nError during generation: " + say.error }, "stop"); return r.end("data: [DONE]\\n\\n"); }
  for (const c of say.text ?? "") send({ content: c });
  // Each request for a tool comes whole, and all of them can carry the same id and place.
  for (const [name, input] of say.calls ?? []) send({ tool_calls: [{ index: 0, id: "call_0", type: "function", function: { name, arguments: JSON.stringify(input) } }] });
  send({}, say.calls ? "tool_calls" : "stop");
  r.end("data: [DONE]\\n\\n");
}).listen(Number(args[args.indexOf("--port") + 1]), "127.0.0.1");
`;

function setup(t, say, more = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hb-jarvis-"));
  const folder = path.join(dir, "home");
  fs.mkdirSync(folder);
  const file = path.join(dir, "jarvis.cjs");
  fs.writeFileSync(file, FAKE, { mode: 0o755 });
  fs.writeFileSync(path.join(folder, "say.json"), JSON.stringify(say));
  const j = new OpenJarvis({ folder, find: () => file, findOllama: () => null, ...more });
  t.after(() => (j.close(), fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 })));
  const seen = () => fs.readFileSync(path.join(folder, "seen.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  return { j, folder, seen };
}
const addTask = (did) => ({ name: "add_task", description: "Add a task", schema: z.object({ text: z.string() }), run: ({ text }) => (did.push(text), "Added.") });
const skip = process.platform === "win32" && "the stand-in is a script that Windows can't start directly";

test("OpenJarvis uses Homebase's tools and keeps a conversation Claude can take over", { skip }, async (t) => {
  const did = [];
  const { j, folder, seen } = setup(t, [{ calls: [["add_task", { text: "milk" }], ["add_task", { text: "eggs" }], ["add_task", { wrong: 1 }]] }, { text: "Added both." }]);
  process.env.ANTHROPIC_API_KEY = "must not be passed on";
  t.after(() => delete process.env.ANTHROPIC_API_KEY);
  const messages = [{ role: "user", content: "add milk and eggs" }];
  let live = "";
  assert.equal(await j.loop({ system: "You are the main agent.", messages, tools: [addTask(did)], onText: (x) => (live += x) }), "Added both.");
  assert.deepEqual(did, ["milk", "eggs"]);
  assert.equal(live, "Added both.");
  const ids = messages[1].content.map((b) => b.id);
  assert.equal(new Set(ids).size, 3);
  assert.deepEqual(messages[2].content.map((b) => [b.tool_use_id, b.is_error]), ids.map((id, i) => [id, i === 2]));
  const [first, second] = seen();
  assert.deepEqual([first.model, first.messages[0].role, first.tools[0].function.name], ["qwen3.5:9b", "system", "add_task"]);
  assert.deepEqual(second.messages.slice(-3).map((m) => m.role), ["tool", "tool", "tool"]);
  const env = JSON.parse(fs.readFileSync(path.join(folder, "env.json"), "utf8"));
  assert.match(env.NIM_HOST, /127\.0\.0\.1/);
  assert.ok(!env.ANTHROPIC_API_KEY && env.OPENJARVIS_API_KEY.length > 40);
  assert.match(fs.readFileSync(path.join(folder, "config.toml"), "utf8"), /\[analytics\]\nenabled = false/);
});

test("its models are listed without the ones that run elsewhere, and the chosen one is used", { skip }, async (t) => {
  let chosen;
  const { j, seen } = setup(t, [{ text: "Hi." }], { pick: () => chosen });
  assert.deepEqual(await j.status(), { installed: true, ready: true, models: ["qwen3.5:9b", "small:2b"], model: "qwen3.5:9b", problem: null });
  chosen = "small:2b";
  await j.loop({ system: "s", messages: [{ role: "user", content: "hi" }], tools: [addTask([])] });
  assert.equal(seen()[0].model, "small:2b");
});

test("one question comes back in the form asked for, and pictures are turned down", { skip }, async (t) => {
  const { j } = setup(t, [{ calls: [["answer", { n: 4 }]] }, { text: 'Sure: {"n": 5}' }, { text: "A plain answer." }]);
  const schema = { type: "object", properties: { n: { type: "number" } } };
  const content = [{ type: "text", text: "2+2" }];
  assert.deepEqual(await j.once({ system: "s", content, schema }), { n: 4 });
  assert.deepEqual(await j.once({ system: "s", content, schema }), { n: 5 });
  assert.equal(await j.once({ system: "s", content }), "A plain answer.");
  await assert.rejects(j.once({ system: "s", content: [{ type: "image" }] }), /can't look at pictures/);
});

test("a helper searches the web through OpenJarvis's own agent", { skip }, async (t) => {
  const { j, seen } = setup(t, [{ calls: [["search_web", { question: "High tide today" }]] }, { text: "4 pm, https://example.com" }, { text: "High tide is at 4." }]);
  const shown = [];
  await j.loop({ system: "s", messages: [{ role: "user", content: "tide?" }], tools: [], serverTools: [{ name: "web_search" }], onMessage: (m) => shown.push(...m.content) });
  assert.ok(shown.some((b) => b.type === "server_tool_use" && b.input.query === "High tide today"));
  const [, search, after] = seen();
  assert.ok(!search.tools && !search.stream);
  assert.match(JSON.stringify(after.messages), /4 pm, https:/);
});

test("trouble is explained, and Stop ends a slow answer", { skip }, async (t) => {
  const { j } = setup(t, [{ error: "Ollama not reachable at http://localhost:11434" }, "hang"]);
  const go = (signal) => j.loop({ system: "s", messages: [{ role: "user", content: "hi" }], tools: [addTask([])], signal });
  await assert.rejects(go(), /Open Ollama from the Start menu/);
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 100);
  await assert.rejects(go(stop.signal), { name: "AbortError" });
  const none = new OpenJarvis({ folder: os.tmpdir(), find: () => null });
  assert.equal((await none.status()).installed, false);
  await assert.rejects(none.once({ system: "s", content: [] }), /not installed/);
});

test("a long conversation is cut to its newest part and never starts with a tool's answer", () => {
  const use = (i) => [{ role: "assistant", content: [{ type: "tool_use", id: `t${i}`, name: "x", input: {} }] }, { role: "user", content: [{ type: "tool_result", tool_use_id: `t${i}`, content: "r".repeat(900) }] }];
  const chat = Array.from({ length: 40 }, (_, i) => [{ role: "user", content: `ask ${i}` }, ...use(i), { role: "assistant", content: [{ type: "text", text: "ok" }] }]).flat();
  const short = recent(chat, 5000);
  assert.ok(JSON.stringify(short).length <= 5200 && short[0].content.startsWith("ask") && short.at(-1).content === "ok");
  const job = recent([{ role: "user", content: "the job" }, ...Array.from({ length: 40 }, (_, i) => use(i)).flat()], 5000);
  assert.ok(JSON.stringify(job).length <= 5200);
  assert.deepEqual([job[0].content, job[1].role, job.at(-1).tool_call_id], ["the job", "assistant", "t39"]);
});
