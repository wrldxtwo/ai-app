import test from "node:test";
import assert from "node:assert/strict";
import { BUILT_IN_TABS, Design, bright, dark } from "../lib/design.js";
import { rig } from "./rig.js";

function make() {
  const settings = {};
  const look = { theme: "rain", scene: "tokyo", glass: 10, ring: 520, orb: 96 };
  return { settings, look, d: new Design({ settings: () => settings, changed: () => {}, look: () => look, setLook: (p) => Object.assign(look, p) }) };
}
const ids = (d) => d.tabs().map((t) => t.id);

test("one change can touch many things, and one undo takes it all back", () => {
  const { d, look } = make();
  assert.deepEqual(ids(d), BUILT_IN_TABS.map(([id]) => id));
  const before = JSON.stringify(d.view());
  d.change({ tabs: [{ id: "social", hidden: true }, { id: "spanish", position: 1, name: "Español" }], textSize: 120, theme: "green", glass: 30, css: "nav { gap: 4px; }" });
  assert.equal(ids(d)[1], "spanish");
  assert.equal(d.tab("spanish").name, "Español");
  assert.equal(d.tab("social").hidden, true);
  assert.deepEqual([d.view().textSize, look.theme, look.glass], [120, "green", 30]);
  assert.equal(d.undo(), true);
  assert.equal(JSON.stringify(d.view()), before);
  assert.deepEqual([look.theme, look.glass], ["rain", 10]);
  assert.equal(d.undo(), false);
});

test("changes that would break the app are refused or softened", () => {
  const { d } = make();
  for (const id of ["home", "settings"]) assert.throws(() => d.change({ tabs: [{ id, hidden: true }] }), /has to stay/);
  assert.throws(() => d.change({ tabs: [{ id: "nope", hidden: true }] }), /no tab/);
  for (const css of ["@import 'x'", "a{background:url(https://x.y)}", "a{background:URL (x)}"]) assert.throws(() => d.change({ css }), /can't load/);
  assert.throws(() => d.change({ accent: "red" }), /has to look like/);
  assert.equal(d.view().canUndo, false, "a refused change leaves nothing behind");
  assert.equal(d.change({ textSize: 900 }).textSize, 140);
  assert.notEqual(bright("#000080"), "#000080");
  assert.equal(bright("#8fdcf7"), "#8fdcf7");
  assert.notEqual(dark("#ffffff"), "#ffffff");
  assert.equal(dark("#050d14"), "#050d14");
});

test("own pages: added above Settings, renamed, removed, and kept through a reset", () => {
  const { d } = make();
  const p = d.savePage({ name: "Workout", text: "# Monday" });
  assert.deepEqual(ids(d).slice(-2), [p.id, "settings"]);
  d.change({ tabs: [{ id: p.id, name: "Gym", position: 1 }], startTab: p.id });
  assert.deepEqual([d.tab(p.id).name, ids(d)[1]], ["Gym", p.id]);
  d.savePage({ id: p.id, text: "# Tuesday" });
  d.change({ accent: "#ff7a7a" });
  d.reset();
  assert.deepEqual([d.view().accent, d.view().startTab, d.view().pages[0].text], [null, "home", "# Tuesday"]);
  d.removePage(p.id);
  assert.throws(() => d.tab(p.id), /no tab/);
  d.undo();
  assert.equal(d.view().pages[0].text, "# Tuesday");
});

test("the app can be changed by voice, without the main agent", async () => {
  const { c, did, design, look } = rig();
  const say = async (t) => (await c.run(t)).say;
  assert.match(await say("Change the color to purple"), /^Purple/);
  assert.equal(look.theme, "violet");
  assert.match(await say("Make it red."), /^Red/);
  assert.ok(design.view().accent);
  assert.equal(await say("Undo that"), "Undone.");
  assert.equal(design.view().accent, null);
  assert.match(await say("Hide the social tab"), /Social is hidden/);
  assert.match(await say("Bring back the social tab"), /back/);
  assert.equal(design.tab("social").hidden, false);
  assert.equal(await say("Rename the money tab to Bank Stuff."), "It's called Bank Stuff now.");
  await c.run("Open bank stuff");
  assert.deepEqual(did.at(-1), ["show", "money"]);
  await c.run("Move the Spanish tab to the top");
  assert.equal(design.tabs()[1].id, "spanish");
  await c.run("Move email below videos");
  assert.equal(ids(design).indexOf("email"), ids(design).indexOf("videos") + 1);
  await c.run("Move Spanish to the bottom");
  assert.equal(design.tabs().at(-2).id, "spanish");
  assert.match(await say("Add a new tab called Workout plan"), /Added Workout plan/);
  assert.equal(design.tabs().at(-2).name, "Workout plan");
  await c.run("Make the text bigger");
  assert.equal(design.view().textSize, 110);
  await c.run("Set the background to my desktop");
  assert.equal(look.scene, "clear");
  await c.run("Open the app on tasks");
  assert.equal(design.view().startTab, "tasks");
  await assert.rejects(c.run("Hide the settings tab"), /has to stay/);
  assert.equal((await c.run("Change my email to something calmer")).wait, true); // not a rename
  assert.match(await say("Reset the app"), /usual look/);
});
