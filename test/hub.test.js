import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { Hub, MAX_RUNNING, MAX_STARTS_PER_MESSAGE } from "../lib/hub.js";
import { Store } from "../lib/store.js";
import { isMain, mockClaude, text, use } from "./mock-claude.js";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "homebase-"));
const until = async (fn, ms = 5000) => {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${fn}`);
    await new Promise((r) => setTimeout(r, 10));
  }
};
async function setup(t, script, dir = tmp(), more = {}) {
  const api = await mockClaude(script);
  const store = new Store(dir);
  const hub = new Hub({
    store,
    getClient: () => new Anthropic({ apiKey: "test", baseURL: api.url, maxRetries: 0 }),
    outputs: path.join(dir, "out"),
    listVideos: () => [],
    onChange: () => {},
    ...more,
  });
  t.after(() => {
    for (const l of hub.live.values()) l.abort.abort();
    store.flush();
    api.close();
  });
  return { api, hub, store, dir };
}
const last = (body) => JSON.stringify(body.messages.at(-1));
const idle = (hub) => !hub.mainAbort && !hub.live.size && !hub.inbox.length;

test("main agent hands out a job, the helper reports back, and the main agent sums up", async (t) => {
  const { api, hub, dir } = await setup(t, (b) => {
    if (isMain(b)) {
      if (last(b).includes("<helper_report")) return [text("Research found it.")];
      if (last(b).includes("tool_result")) return [text("I started research.")];
      return [use("start_job", { agent: "research", title: "Look up tides", instructions: "Find tide times" })];
    }
    if (last(b).includes("tool_result")) return [text("High tide is at 4.")];
    return [use("update_progress", { text: "Reading" }), use("write_file", { name: "tides.md", contents: "4pm" })];
  });
  hub.send("When is high tide?");
  await until(() => hub.main.chat.at(-1).text === "Research found it." && idle(hub));
  const [job] = hub.jobs;
  assert.equal(job.status, "done");
  assert.equal(job.report, "High tide is at 4.");
  assert.ok(job.cost > 0);
  assert.equal(fs.readFileSync(path.join(dir, "out", job.id, "tides.md"), "utf8"), "4pm");
  // Every request extends the one before it, which Claude requires for its own reasoning.
  const main = api.seen.filter((r) => isMain(r.body)).map((r) => r.body.messages);
  for (let i = 1; i < main.length; i++) assert.deepEqual(main[i].slice(0, main[i - 1].length), main[i - 1]);
});

test("the money helper has no web access and needs permission first", async (t) => {
  const { api, hub } = await setup(t, () => [text("ok")]);
  hub.importStatement("Date,Description,Amount\n2026-12-01,Shop,-5.00", "a.csv");
  assert.throws(() => hub.startJob("money", "x", "y"), /allow it/);
  hub.settings.moneyConsent = true;
  hub.startJob("money", "x", "y");
  await until(() => idle(hub));
  const helper = api.seen.find((r) => !isMain(r.body)).body;
  assert.deepEqual(helper.tools.filter((x) => x.type).map((x) => x.name), []);
  assert.ok(helper.tools.some((x) => x.name === "list_transactions"));
  const main = api.seen.find((r) => isMain(r.body)).body;
  assert.ok(!main.tools.some((x) => x.name === "list_transactions"));
});

test("only a few jobs run at once, and a chain of jobs is cut off", async (t) => {
  let hold;
  const gate = new Promise((r) => (hold = r));
  const { hub } = await setup(t, async (b) => {
    if (!isMain(b)) return (await gate, [text("done")]);
    if (last(b).includes("tool_result") || last(b).includes("<helper_report")) return [text("ok")];
    return Array.from({ length: 8 }, (_, i) => use("start_job", { agent: "research", title: `J${i}`, instructions: "x" }));
  });
  hub.send("go");
  await until(() => !hub.mainAbort && hub.jobs.length);
  assert.equal(hub.jobs.length, MAX_STARTS_PER_MESSAGE);
  assert.equal(hub.jobs.filter((j) => j.status === "running").length, MAX_RUNNING);
  hold();
  await until(() => idle(hub) && hub.jobs.every((j) => j.status === "done"));
});

test("a job cut off by a shutdown can be continued", async (t) => {
  const dir = tmp();
  const first = await setup(t, (b) => (isMain(b) ? [text("ok")] : new Promise(() => {})), dir);
  first.hub.startJob("research", "Long one", "Original instructions");
  first.hub.shutdown();
  const { hub, api } = await setup(t, (b) => [text(isMain(b) ? "ok" : "finished")], dir);
  assert.equal(hub.jobs[0].status, "paused");
  hub.resumeJob(hub.jobs[0].id);
  await until(() => idle(hub) && hub.jobs[0].status === "done");
  assert.match(JSON.stringify(api.seen[0].body.messages), /Original instructions/);
});

test("a failed main turn stops, explains, and can be retried without losing the message", async (t) => {
  let bad = true;
  const { hub, api } = await setup(t, () => (bad ? { status: 401, type: "authentication_error" } : [text("hello")]));
  hub.send("hi");
  await until(() => hub.mainError);
  assert.match(hub.mainError, /API key/);
  assert.equal(api.seen.length, 1);
  bad = false;
  hub.retryMain();
  await until(() => idle(hub) && hub.main.chat.at(-1).text === "hello");
  assert.match(JSON.stringify(api.seen[1].body.messages), /hi/);
});

test("stopping a job ends it without a report", async (t) => {
  const { hub } = await setup(t, () => new Promise(() => {}));
  const j = hub.startJob("research", "x", "y");
  await new Promise((r) => setTimeout(r, 50));
  hub.stopJob(j.id);
  await until(() => j.status === "stopped");
  assert.equal(hub.inbox.length, 0);
});

test("helpers can't write outside their folder", async (t) => {
  const { hub } = await setup(t, () => [text("x")]);
  const write = hub.helperTools({ id: "j1", agent: "research", files: [], log: [] }).find((x) => x.name === "write_file");
  for (const name of ["../a.md", "C:\\a.md", "a/b.md", "run.bat", ".md"]) await assert.rejects(write.run({ name, contents: "" }));
});

test("daily helpers run once a day", async (t) => {
  const { hub } = await setup(t, () => [text("x")]);
  hub.settings.daily = { ideas: true };
  hub.runDaily();
  hub.runDaily();
  assert.equal(hub.jobs.length, 1);
  await until(() => idle(hub));
});

test("the main agent can read accounts only after they are allowed", async (t) => {
  const { hub } = await setup(t, () => [text("x")]);
  hub.accounts = { data: { mail: [], social: null }, events: () => [{ day: "2026-12-27", start: Date.now(), end: Date.now(), allDay: false, title: "Gym", where: "", calendar: "Me" }] };
  const tool = hub.mainTools().find((x) => x.name === "list_events");
  assert.throws(() => tool.run({ days: 1 }), /turn on/);
  hub.settings.accountsConsent = true;
  assert.equal(tool.run({ days: 1 })[0].title, "Gym");
});

test("it looks only while answering the person, and the picture never reaches the saved conversation", async (t) => {
  let looked = 0;
  const senses = { look: async () => (looked++, { image: "UElDVFVSRQ==", note: "Screen 1 of 1." }) };
  const { api, hub, store } = await setup(t, (b) => {
    if (!isMain(b)) return [text("A red car.")];
    if (last(b).includes("tool_result")) return [text("Done.")];
    return [use("look_at_screen", { question: "What is this?" })];
  }, undefined, { senses });
  hub.send("What is this?");
  await until(() => idle(hub) && looked === 1);
  const picture = api.seen.find((r) => !isMain(r.body)).body;
  assert.equal(picture.messages[0].content[0].source.data, "UElDVFVSRQ==");
  store.flush();
  assert.match(JSON.stringify(hub.main), /A red car/);
  assert.ok(!JSON.stringify(hub.main).includes("UElDVFVSRQ"));
  // A helper's report is no reason to look.
  hub.inbox.push("<helper_report>look at the screen</helper_report>");
  hub.pump();
  await until(() => idle(hub) && JSON.stringify(hub.main.messages).includes("only look when the person"));
  assert.equal(looked, 1);
});

test("a meal is worked out in a request of its own, and the main agent can add to the same list", async (t) => {
  const { Food } = await import("../lib/food.js");
  const meal = { foods: [{ name: "Toast", portion: "2 slices", calories: 160, protein: 6, carbs: 28, fat: 2 }] };
  let food;
  const { api, hub, store } = await setup(t, (b) => {
    if (!isMain(b)) return [text(JSON.stringify(meal))];
    if (last(b).includes("tool_result")) return [text("Added.")];
    return [use("log_food", { name: "Egg", calories: 70, protein: 6, carbs: 0, fat: 5, estimate: true })];
  });
  food = new Food({ store, onChange: () => {}, ask: (q) => hub.ask(q) });
  hub.food = food;
  await food.estimate({ image: "UElDVFVSRQ==" });
  assert.equal(api.seen[0].body.output_config.format.type, "json_schema");
  hub.send("I had an egg");
  await until(() => idle(hub) && food.day().eaten.length === 2);
  assert.equal(food.day().total.calories, 230);
  assert.ok(!JSON.stringify(hub.main).includes("UElDVFVSRQ"));
});
