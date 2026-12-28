import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { Commands, closest, dueIn } from "../lib/commands.js";
import { forSpeech } from "../lib/speech-text.js";
import { bunzip, untar } from "../lib/unpack.js";
import { Voice, called } from "../lib/voice.js";
import { VoicePack } from "../lib/voice-pack.js";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "homebase-"));
const NOW = new Date(2026, 11, 28, 9, 30); // a Monday

function rig() {
  const did = [];
  const task = (id, text, due = null) => ({ id, text, due, done: false });
  const hub = {
    tasks: [task("a", "Call the landlord", "2026-12-20"), task("b", "Post Nine Towns episode 1", "2026-12-28")],
    jobs: [], settings: {},
    addTask(text, due) { const t = task(`t${this.tasks.length}`, text, due); this.tasks.push(t); return t; },
    updateTask(id, patch) { Object.assign(this.tasks.find((t) => t.id === id), patch); },
    removeTask(id) { this.tasks = this.tasks.filter((t) => t.id !== id); },
    send: (t, o) => did.push(["send", t, o.voice]),
    askAgent: (a, t) => did.push(["ask", a, t]),
    moneyView: () => ({ month: "2026-12", spent: 412.4 }),
  };
  const words = [{ es: "Gracias", en: "Thank you", example: "Gracias por todo.", exampleEn: "Thanks for everything.", known: false }, { es: "el agua", en: "water", example: "Quiero agua.", exampleEn: "I want water.", known: false }];
  const spanish = { view: () => ({ words }), setKnown: (es, known) => { words.find((w) => w.es === es).known = known; }, more: async () => {} };
  const start = +new Date(2026, 11, 28, 14, 30);
  const accounts = { events: () => [{ day: "2026-12-28", title: "Dentist", start, end: start + 36e5 }], view: () => ({ calendars: [{}], mail: [{ messages: [{ unread: true, at: 1, from: "Mia", subject: "Lunch" }] }] }) };
  const c = new Commands({ hub, spanish, accounts, now: () => NOW, videos: () => [{ id: "v1", name: "mail-from-tomorrow-small" }, { id: "v2", name: "inthistown-ep1" }], pc: () => ({ cpu: 12, ram: { used: 4, total: 16 }, disk: null }), show: (...a) => did.push(["show", ...a]), app: (...a) => did.push(["app", ...a]) });
  return { c, hub, did, words };
}

test("the wake word is found at the start or end, and only there", () => {
  assert.deepEqual(called("Hey Jarvis, open my tasks.", "jarvis"), { rest: "open my tasks.", at: "start" });
  assert.deepEqual(called("Jarvis.", "jarvis"), { rest: "", at: "start" });
  assert.deepEqual(called("Good morning, Jarvis!", "jarvis"), { rest: "Good morning", at: "end" });
  assert.deepEqual(called("Home base, what time is it?", "homebase"), { rest: "what time is it?", at: "start" });
  for (const t of ["I think Jarvis is great in that movie", "open my tasks", "computers are slow"]) assert.equal(called(t, "jarvis"), null, t);
});

test("due dates come off the end of a task", () => {
  assert.deepEqual(dueIn("Call Mom tomorrow.", NOW), { text: "Call Mom", due: "2026-12-29" });
  assert.deepEqual(dueIn("pay rent on Friday", NOW), { text: "pay rent", due: "2027-01-01" });
  assert.deepEqual(dueIn("plan next Monday", NOW), { text: "plan", due: "2027-01-04" });
  assert.deepEqual(dueIn("read today's paper", NOW), { text: "read today's paper", due: null });
});

test("commands do what was asked", async () => {
  const cases = [
    ["Open my calendar.", /Dentist at 2:30 PM/, ["show", "calendar"]],
    ["opened my calendar.", /Dentist at 2:30 PM/, ["show", "calendar"]],
    ["Can you show me the Spanish tab, please?", "", ["show", "spanish"]],
    ["What time is it?", "It's 9:30 AM.", null],
    ["What's the time?", "It's 9:30 AM.", null],
    ["What's on my list?", /2 open tasks, 1 of them late\. Call the landlord and Post Nine Towns/, ["show", "tasks"]],
    ["Any new emails?", /1 unread email\. The newest is from Mia/, ["show", "email"]],
    ["Play Mail From Tomorrow.", "", ["show", "videos", { play: "v1" }]],
    ["Research the best heat pumps for a small house.", /looking into the best heat pumps/, ["ask", "research", "The best heat pumps for a small house"]],
    ["Change the color to purple", "Purple.", ["app", "theme", "violet"]],
    ["Hide the panel", "", ["app", "hide"]],
    ["Stop listening.", "", ["app", "mute"]],
    ["How's my computer doing?", /12 percent, memory at 25 percent/, ["show", "pc"]],
    ["How much have I spent this month?", "412 dollars in December.", ["show", "money"]],
    ["Good morning", /^Good morning\. It's Monday, December 28\./, ["show", "home"]],
  ];
  for (const [said, reply, act] of cases) {
    const { c, did } = rig();
    const r = await c.run(said);
    if (reply instanceof RegExp) assert.match(r.say, reply, said);
    else assert.equal(r.say, reply, said);
    if (act) assert.deepEqual(did[0], act, said);
  }
});

test("tasks by voice: added with a date, finished by a few words, deleted only after a yes", async () => {
  const { c, hub } = rig();
  assert.equal((await c.run("Remind me to call Dr. Lopez tomorrow.")).say, "Added Call Dr. Lopez for Tuesday.");
  assert.equal(hub.tasks.at(-1).due, "2026-12-29");
  assert.equal((await c.run("Add a task to buy milk")).say, "Added Buy milk.");
  assert.equal((await c.run("Add wash the car to my list.")).say, "Added Wash the car.");
  assert.match((await c.run("Mark call the landlord as done.")).say, /^Done: Call the landlord/);
  assert.equal(hub.tasks[0].done, true);
  await assert.rejects(c.run("Delete the elephant"), /which task/);
  const n = hub.tasks.length;
  assert.deepEqual(await c.run("Delete buy milk"), { say: "Delete Buy milk? Say yes or no.", ask: true });
  assert.equal((await c.run("No.")).say, "Okay, I left it alone.");
  assert.equal(hub.tasks.length, n);
  await c.run("Delete buy milk");
  await c.run("What time is it");
  assert.equal((await c.run("yes")).wait, true); // the question lapsed, so "yes" is ordinary talk
  assert.equal(hub.tasks.length, n);
  await c.run("Delete buy milk");
  assert.equal((await c.run("Yes, do it.")).say, "Deleted.");
  assert.equal(hub.tasks.length, n - 1);
});

test("Spanish by voice: says words in Spanish, slower on request, and moves on", async () => {
  const { c, words, did } = rig();
  assert.deepEqual((await c.run("How do you say thank you in Spanish?")).say.map((p) => [p.lang, p.text]), [["es", "Gracias"], ["en", "Thank you."], ["es", "Gracias por todo."]]);
  assert.deepEqual((await c.run("Say it slowly")).say, [{ lang: "es", text: "Gracias", speed: 0.65 }]);
  assert.equal((await c.run("I know this one")).say[0].text, "el agua");
  assert.equal(words[0].known, true);
  assert.equal((await c.run("Pronounce agua")).say[0].text, "el agua");
  assert.equal((await c.run("What's house in Spanish")).say[0].text, "la casa");
  assert.equal((await c.run("How do you say skateboard in Spanish?")).wait, true);
  assert.deepEqual(did.find((d) => d[0] === "send"), ["send", "How do you say skateboard in Spanish?", true]);
});

test("a task is only picked when the match is clear", () => {
  const items = [{ n: "Call Mom" }, { n: "Call Dad" }];
  assert.equal(closest("call", items, (x) => x.n), null);
  assert.equal(closest("call dad", items, (x) => x.n).n, "Call Dad");
});

function mouth(run = async () => ({ say: "Done." }), knows = () => false) {
  const log = [];
  let now = 1000;
  const v = new Voice({ worker: (m) => log.push(m), play: (a) => log.push(["play", a.id]), hush: () => {}, run, knows, voiceFor: () => ({ dir: "d", model: "m" }), onChange: () => {}, now: () => now });
  v.start("jarvis");
  return { v, log, pass: (ms) => (now += ms) };
}

test("listening: ignores talk that isn't for it, answers its name, then keeps listening for a moment", async () => {
  const ran = [];
  const { v, log, pass } = mouth(async (t) => (ran.push(t), { say: "Okay." }));
  await v.hear("Did you see the game last night?");
  assert.deepEqual([ran.length, v.heard, v.state], [0, "", "waiting"]);
  await v.hear("Jarvis.");
  assert.equal(v.state, "listening");
  v.speech(true);
  assert.equal(v.state, "hearing");
  pass(9000); // a long sentence that began in time still counts
  v.speech(false);
  await v.hear("What time is it?");
  assert.deepEqual(ran, ["What time is it?"]);
  assert.equal(v.state, "speaking");
  v.played(log.at(-1).id);
  assert.equal(v.state, "waiting");
  v.speech(true);
  await v.hear("And turn that down.");
  assert.equal(ran.length, 1);
  v.stop();
});

test("speaking: can be stopped, can be interrupted by name, and doesn't answer itself", async () => {
  const ran = [];
  const { v } = mouth(async (t) => (ran.push(t), { say: "One. Two." }));
  await v.hear("Jarvis, talk");
  await v.hear("One. Two.");
  assert.equal(v.state, "speaking");
  await v.hear("Stop.");
  assert.equal(v.state, "waiting");
  await v.hear("Jarvis, talk");
  await v.hear("Jarvis, open my tasks");
  assert.equal(ran.length, 3);
  v.stop();
  assert.equal(v.state, "off");
});

test("questions keep it listening, and problems are said out loud", async () => {
  const a = mouth(async () => ({ say: "Sure?", ask: true }));
  await a.v.hear("Jarvis, delete it");
  a.v.played(a.log.at(-1).id);
  assert.equal(a.v.state, "listening");
  a.v.stop();
  const b = mouth(async () => { throw new Error("No key yet."); });
  await b.v.hear("Jarvis, do something hard");
  assert.equal(b.log.at(-1).text, "No key yet.");
  b.v.stop();
});

test("answers are read without symbols, with Spanish in a Spanish voice, and not for too long", () => {
  assert.deepEqual(forSpeech("**Hello** is <es>hola</es>. See [this](https://x.com)."), [{ lang: "en", text: "Hello is" }, { lang: "es", text: "hola" }, { lang: "en", text: ". See this." }]);
  assert.deepEqual(forSpeech("## Plan\n- one\n- two"), [{ lang: "en", text: "Plan. one. two" }]);
  const long = forSpeech("This is a sentence. ".repeat(80));
  assert.equal(long.at(-1).text, "The rest is on your screen.");
  assert.ok(long[0].text.length <= 700);
  assert.deepEqual(forSpeech("| a | b |\n|---|---|"), []);
});

/** A small .tar.bz2 made with the system's own tools. */
function archive() {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, "top/sub"), { recursive: true });
  const text = "aaaaaaaaaaaaaaaaaaaa" + "homebase ".repeat(30000) + crypto.randomBytes(300000).toString("hex");
  fs.writeFileSync(path.join(dir, "top/sub/words.txt"), text);
  fs.writeFileSync(path.join(dir, "top/voice.onnx"), Buffer.alloc(300, 0));
  execFileSync("tar", ["-cjf", "a.tar.bz2", "top"], { cwd: dir });
  return { data: fs.readFileSync(path.join(dir, "a.tar.bz2")), text };
}

test("unpacking matches the original, and nothing lands outside the folder", () => {
  const { data, text } = archive();
  const dir = tmp();
  untar(bunzip(data), dir);
  assert.equal(fs.readFileSync(path.join(dir, "sub/words.txt"), "utf8"), text);
  assert.throws(() => bunzip(data.subarray(0, 5000)), /incomplete/);
  const evil = Buffer.alloc(1536);
  evil.write("top/../../../escaped.txt");
  evil.write("00000000001", 124);
  evil[156] = 48;
  untar(evil, path.join(dir, "inner"));
  assert.ok(!fs.existsSync(path.join(dir, "escaped.txt")) && !fs.existsSync(path.join(dir, "../escaped.txt")));
});

test("voices are checked, downloaded once, and a damaged one is refused", async () => {
  const { data } = archive();
  const sum = crypto.createHash("sha256").update(data).digest("hex");
  const part = { id: "one", size: data.length, sum, model: "voice.onnx", url: "https://x/one.tar.bz2" };
  let asked = 0;
  const make = (parts) => new VoicePack({ dir: tmp(), parts, fetchFn: async () => (asked++, new Response(data)), unpack: async (f, d) => untar(bunzip(fs.readFileSync(f)), d) });
  const pack = make([part]);
  await Promise.all([pack.ensure(["one"]), pack.ensure(["one"])]);
  await pack.ensure(["one"]);
  assert.equal(asked, 1);
  assert.ok(pack.has("one"));
  assert.equal(pack.progress, null);
  const bad = make([{ ...part, sum: "0" }]);
  await assert.rejects(bad.ensure(["one"]), /damaged/);
  assert.ok(!bad.has("one"));
  assert.deepEqual(fs.readdirSync(bad.dir), []);
});
