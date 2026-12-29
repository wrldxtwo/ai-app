import test from "node:test";
import assert from "node:assert/strict";
import { dueIn } from "../lib/commands.js";
import { Food } from "../lib/food.js";
import { rig } from "./rig.js";

const plate = { foods: [{ name: "Rice", portion: "1 cup", calories: 205.4, protein: 4.3, carbs: 45, fat: 0.4 }, { name: "Chicken", portion: "150 g", calories: 248, protein: 46, carbs: 0, fat: 5 }] };
const make = (answer = plate) => {
  const saved = {};
  const asked = [];
  let at = new Date(2026, 11, 28, 13);
  const food = new Food({ store: { load: (_n, d) => d, save: (n, v) => { saved[n] = JSON.stringify(v); } }, onChange: () => {}, now: () => new Date(at), ask: async (q) => { asked.push(q); if (answer instanceof Error) throw answer; return answer; } });
  return { food, saved, asked, setNow: (d) => { at = d; } };
};

test("a picture of a meal is added to today and never saved", async () => {
  const { food, saved, asked } = make();
  await food.estimate({ image: "UElDVFVSRQ==", text: "half the rice" });
  assert.deepEqual(asked[0].content.map((c) => c.type), ["image", "text"]);
  assert.match(asked[0].content[1].text, /half the rice/);
  assert.deepEqual(food.day().total, { calories: 453, protein: 50, carbs: 45, fat: 5 });
  assert.ok(food.day().eaten.every((e) => e.guess));
  assert.ok(!saved.food.includes("UElDVFVSRQ"));
  assert.equal(food.view().busy, false);
});

test("entries can be corrected and removed, and bad numbers change nothing", () => {
  const { food } = make();
  const { id } = food.add({ name: "Eggs", calories: 140, protein: 12, carbs: 1, fat: 10, guess: true });
  assert.throws(() => food.update(id, { name: "X", calories: -5 }), /right/);
  assert.equal(food.day().eaten[0].name, "Eggs");
  food.update(id, { calories: "210" });
  assert.deepEqual([food.day().total.calories, food.day().eaten[0].guess], [210, false]);
  food.setGoals({ calories: 2000, protein: 150 });
  food.setGoals({ protein: "" });
  assert.deepEqual(food.goals, { calories: 2000 });
  food.remove(id);
  assert.equal(food.day().eaten.length, 0);
});

test("each day starts empty, and an answer without food or a failure adds nothing", async () => {
  const { food, setNow } = make();
  await food.estimate({ text: "chicken and rice" });
  setNow(new Date(2026, 11, 29, 8));
  assert.equal(food.day().eaten.length, 0);
  assert.equal(food.view().eaten.length, 2);
  await assert.rejects(food.estimate({ text: " " }), /Type what you ate/);
  await assert.rejects(make({ foods: [] }).food.estimate({ image: "A" }), /No food/);
  await assert.rejects(make({ nope: 1 }).food.estimate({ image: "A" }), /could not be worked out/);
  const down = make(new Error("offline")).food;
  await assert.rejects(down.estimate({ text: "toast" }), /offline/);
  assert.deepEqual([down.view().busy, down.view().eaten.length], [false, 0]);
});

test("macros can be asked for aloud, and tasks typed on Home are for today unless they say otherwise", async () => {
  const { c } = rig();
  for (const q of ["what are my macros", "how many calories have I had today", "how's my protein"]) assert.match((await c.run(q)).say, /640 calories of 2000, 40 grams of protein/, q);
  const now = new Date(2026, 11, 28, 12);
  assert.deepEqual(dueIn("x today", now), { text: "x", due: "2026-12-28" });
  assert.equal(dueIn("Call Mom tomorrow", now).due, "2026-12-29");
});
