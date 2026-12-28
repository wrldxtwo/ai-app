import test from "node:test";
import assert from "node:assert/strict";
import { Senses } from "../lib/senses.js";
import { rig } from "./rig.js";

const make = () => {
  const settings = {};
  let at = 1e12;
  const states = [];
  const s = new Senses({ settings: () => settings, changed: () => {}, onChange: () => states.push(s.using), now: () => at, screen: async (o) => ({ image: "A", note: JSON.stringify(o) }), camera: async () => { throw new Error("No camera."); } });
  return { s, settings, states, wait: (ms) => { at += ms; } };
};

test("everything is off until it is turned on, and says when it is looking", async () => {
  const { s, states } = make();
  await assert.rejects(s.look("screen"), /Settings, under Eyes and ears/);
  assert.throws(() => s.recent(5), /is off/);
  s.heard("secret");
  assert.equal(s.lines.length, 0);
  s.set({ screen: true, camera: true });
  assert.deepEqual(await s.look("screen", { screen: 2 }), { image: "A", note: '{"screen":2}' });
  await assert.rejects(s.look("camera"), /No camera/);
  assert.deepEqual(states, ["screen", null, "camera", null]);
});

test("words from the computer are kept for a short time and dropped when turned off", () => {
  const { s, settings, wait } = make();
  s.set({ sound: true });
  s.heard("first words");
  wait(16 * 60e3);
  s.heard("later words");
  assert.match(s.recent(15), /later words/);
  assert.equal(s.lines.length, 1);
  assert.ok(!JSON.stringify(settings).includes("words"));
  s.set({ sound: false });
  assert.equal(s.lines.length, 0);
});

test("it can be told to stop looking and listening without the main agent", async () => {
  const { c, did } = rig();
  await c.run("stop listening to my computer");
  await c.run("close your eyes");
  assert.deepEqual(did, [["app", "ears", false], ["app", "eyes", false]]);
  assert.equal(c.find("look at my screen"), null);
});
