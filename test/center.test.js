import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { Center, readReport } from "../lib/center.js";
import { sampleReport } from "./sample-report.js";

const NOW = new Date(2026, 11, 28, 17, 30);
function rig(report = sampleReport(NOW)) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "hb-center-")), "report.json");
  if (report) fs.writeFileSync(file, JSON.stringify(report));
  const saved = {};
  const added = [];
  const removed = [];
  const store = { load: (k, d) => saved[k] ?? d, save: (k, v) => { saved[k] = structuredClone(v); } };
  const make = () => new Center({ store, file, addTask: (...a) => ({ id: `t${added.push(a)}` }), removeTask: (id) => removed.push(id), onChange: () => {}, now: () => +NOW });
  return { file, added, removed, make, c: make() };
}

test("a report is read, and only read again once it changes", async () => {
  const { c, file } = rig();
  assert.equal(await c.check(), true);
  assert.equal(await c.check(), false);
  assert.equal(c.view().report.social.length, 2);
  assert.equal(c.view().report.google.at(-1).calls, 87);
  fs.writeFileSync(file, "half a fi");
  fs.utimesSync(file, 1e9, 1e9);
  await c.check();
  assert.match(c.view().problem, /could not be read/);
  assert.equal(c.view().report.business, "Sample Audio", "the last good report stays");
});

test("no report means nothing to show and nothing to say", async () => {
  const { c } = rig(null);
  assert.equal(await c.check(), false);
  assert.deepEqual([c.view().report, c.asks(), c.aloud()], [null, [], ""]);
});

test("odd parts of a report are left out and links must be https", () => {
  const r = readReport(JSON.stringify({
    version: 1, at: "2026-12-28T10:00:00Z",
    asks: [{ id: "x" }, 4, { id: "y", ask: "Done?", url: "javascript:alert(1)" }],
    jobs: [{ id: "j", title: "Backwards", start: "2026-12-28T12:00:00Z", end: "2026-12-28T10:00:00Z" }],
    google: [{ month: "December", calls: 4 }], reviews: [{ name: "A", stars: 9 }], social: "no", email: { unread: "7" },
  }));
  assert.deepEqual([r.asks.length, r.asks[0].url, r.jobs, r.google, r.reviews, r.social, r.email.unread], [1, null, [], [], [], [], 7]);
  assert.throws(() => readReport('{"version":2}'));
  assert.throws(() => readReport("[]"));
});

test("jobs that should be over are asked about, and answers stick", async () => {
  const { c, make, added, removed } = rig();
  await c.check();
  const ids = c.asks().map((a) => a.id);
  assert.ok(ids.includes("job-a") && !ids.includes("job-c"), "only jobs that have ended");
  assert.ok(!ids.some((id) => id.startsWith("job-old")), "not jobs from long ago");
  c.answer("job-a", "done");
  c.answer("parts", "task");
  c.answer("parts", "task");
  assert.deepEqual(added, [["Pick up the subwoofer for Sam", "2026-12-28"]], "added once");
  const again = make();
  await again.check();
  assert.ok(!again.asks().some((a) => ["job-a", "parts"].includes(a.id)));
  again.unanswer("job-a");
  assert.ok(again.asks().some((a) => a.id === "job-a"));
  assert.deepEqual(removed, []);
  again.unanswer("parts");
  assert.deepEqual(removed, ["t1"], "taking back a not yet also takes back its task");
  assert.throws(() => c.answer("quote", "maybe"));
});

test("the spoken report leads with the brief and the first question", async () => {
  const { c } = rig();
  await c.check();
  assert.match(c.aloud(), /^Four jobs today.*things need an answer\. First: Did you pick up/);
});
