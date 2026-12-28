import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ClaudeCode, findClaude, offerTools } from "../lib/claude-code.js";
import { HeldKey } from "../lib/hold.js";
import { copyCard, findCards, readCard } from "../lib/offload.js";
import { Skills } from "../lib/skills.js";
import { Voice } from "../lib/voice.js";
import { z } from "zod";
import { mockClaude, text, use } from "./mock-claude.js";
import { rig } from "./rig.js";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test("a held key ends when its repeats stop, and a tap is told apart", async () => {
  const did = [];
  const k = new HeldKey({ down: () => did.push("down"), up: (held) => did.push(held), first: 60, gap: 40 });
  for (let i = 0; i < 5; i++) { k.press(); await wait(10); }
  await wait(70);
  k.press();
  await wait(90);
  assert.deepEqual(did, ["down", true, "down", false]);
});

test("hold to talk takes everything said until the key is let go", async () => {
  const ran = [];
  const sent = [];
  const v = new Voice({ worker: (m) => sent.push(m.type), play: () => {}, hush: () => {}, run: async (t) => (ran.push(t), { say: "" }), knows: () => false, voiceFor: () => ({}), onChange: () => {} });
  v.start("jarvis");
  await v.hear("nobody asked");
  v.hold();
  assert.equal(v.state, "listening");
  await v.hear("what is due");
  await v.hear("on Friday");
  v.release(true);
  assert.deepEqual(sent, ["flush"]);
  await v.flushed();
  assert.deepEqual(ran, ["what is due on Friday"]);
  v.hold();
  v.release(false); // a tap: the next thing said counts
  await v.hear("good morning");
  assert.equal(ran[1], "good morning");
  v.stop();
});

test("skills are kept, named once, and can be run by name", async () => {
  const settings = {};
  const s = new Skills({ settings: () => settings, changed: () => {} });
  const { id } = s.save({ name: "Plan week", when: "Sundays", text: "1. Look at tasks" });
  assert.match(s.index(), /Morning brief .*Plan week/);
  assert.throws(() => s.save({ name: "plan week", text: "x" }), /already/);
  s.save({ id, text: "1. Look at the calendar" });
  assert.equal(settings.skills.at(-1).text, "1. Look at the calendar");
  s.remove(id);
  assert.ok(!s.index().includes("Plan week"));
  const { c, did } = rig();
  assert.deepEqual(await c.run("run morning brief"), { wait: true });
  assert.match(did[0][1], /skill called Morning brief/);
});

test("a camera card is copied straight away, keeps its own files, and nothing is replaced", async () => {
  const { c, did } = rig();
  assert.ok(c.own("offload my card") && !c.own("what is on my card"));
  assert.match((await c.run("offload my card")).say, /3 files, 2 GB/);
  assert.deepEqual(did, [["copy"]]);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hb-card-"));
  const [card, to] = [path.join(dir, "card"), path.join(dir, "to")];
  fs.mkdirSync(path.join(card, "DCIM", "100"), { recursive: true });
  fs.writeFileSync(path.join(card, "DCIM", "100", "A.MP4"), "video");
  fs.writeFileSync(path.join(card, "DCIM", "100", "B.MOV"), "more");
  fs.writeFileSync(path.join(card, "DCIM", "100", "notes.exe"), "no");
  assert.deepEqual(findCards([card, dir]), [card]);
  const first = await copyCard(readCard(card), to);
  assert.deepEqual([first.copied, first.already, first.failed], [2, 0, []]);
  fs.writeFileSync(path.join(to, "DCIM", "100", "A.MP4"), "edited by hand");
  const second = await copyCard(readCard(card), to);
  assert.deepEqual([second.copied, second.already, second.failed.length], [0, 1, 1]);
  assert.equal(fs.readFileSync(path.join(to, "DCIM", "100", "A.MP4"), "utf8"), "edited by hand");
  assert.equal(fs.readdirSync(path.join(card, "DCIM", "100")).length, 3);
  fs.rmSync(dir, { recursive: true });
});

const addTask = (did) => ({ name: "add_task", description: "Adds a task", schema: z.object({ text: z.string() }), run: (i) => (did.push(i.text), "Added.") });

test("Homebase's tools are offered only to whoever has the password", async () => {
  const did = [];
  const s = await offerTools([addTask(did)]);
  const ask = (method, params, password = s.password) => fetch(s.url, { method: "POST", headers: { authorization: `Bearer ${password}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  assert.equal((await ask("tools/call", { name: "add_task", arguments: { text: "x" } }, "wrong")).status, 403);
  assert.equal((await (await ask("tools/list")).json()).result.tools[0].inputSchema.type, "object");
  assert.equal((await (await ask("tools/call", { name: "add_task", arguments: {} })).json()).result.isError, true);
  assert.equal((await (await ask("tools/call", { name: "add_task", arguments: { text: "milk" } })).json()).result.isError, false);
  assert.deepEqual(did, ["milk"]);
  s.close();
});

test("thinking through Claude Code uses Homebase's tools and goes on with the same conversation", { skip: !findClaude() && "Claude Code is not installed here" }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hb-code-"));
  const newest = (b) => JSON.stringify(b.messages.filter((m) => m.role === "user").at(-1));
  const api = await mockClaude((b) => (newest(b).includes("tool_result") ? [text("Added it.")] : newest(b).includes("add milk") ? [use("mcp__homebase__add_task", { text: "milk" })] : [text("Hello.")]));
  // Its own empty settings folder and a pretend Claude, so the person's sign-in and plan are never touched.
  const code = new ClaudeCode({ folder: path.join(dir, "run"), env: { CLAUDE_CONFIG_DIR: path.join(dir, "config"), ANTHROPIC_BASE_URL: api.url, ANTHROPIC_API_KEY: "test", NO_PROXY: "127.0.0.1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" } });
  const did = [];
  const memo = {};
  const messages = [{ role: "user", content: "add milk" }];
  const go = () => code.loop({ model: "claude-opus-5-6", system: "You are the main agent.", messages, tools: [addTask(did)], memo });
  assert.equal(await go(), "Added it.");
  assert.deepEqual(did, ["milk"]);
  const { session } = memo;
  messages.push({ role: "user", content: "hello" });
  assert.equal(await go(), "Hello.");
  assert.equal(memo.session, session);
  assert.ok(JSON.stringify(api.seen.at(-1).body.messages).includes("add milk"));
  assert.ok(!api.seen.some((s) => (s.body.tools ?? []).some((t) => /^(Bash|Write|Edit|Read)$/.test(t.name))));
  api.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
