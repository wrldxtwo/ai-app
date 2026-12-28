"use strict";
// The Food tab, and the line about food on Home. Loaded before app.js, whose helpers it uses.

const MACROS = [["calories", "Calories", ""], ["protein", "Protein", " g"], ["carbs", "Carbs", " g"], ["fat", "Fat", " g"]];
const eatenOn = (day) => S.food.eaten.filter((e) => e.day === day);
const foodTotal = (list, k) => list.reduce((n, e) => n + e[k], 0);
const foodNumbers = (list) => MACROS.map(([k, name, unit]) => `${foodTotal(list, k).toLocaleString()}${unit || " calories"}${unit ? ` ${name.toLowerCase()}` : ""}`).join(", ");

/** Makes a picture small enough to send and turns it into a JPEG. */
async function foodPicture(file) {
  let pic;
  try {
    pic = await createImageBitmap(file);
  } catch {
    throw new Error("Homebase can't open that picture. iPhone pictures ending in .heic have to be saved as JPEG first.");
  }
  const shrink = Math.min(1, 1400 / Math.max(pic.width, pic.height));
  const c = h("canvas", { width: Math.round(pic.width * shrink), height: Math.round(pic.height * shrink) });
  c.getContext("2d").drawImage(pic, 0, 0, c.width, c.height);
  pic.close();
  return c.toDataURL("image/jpeg", 0.85);
}

function viewFood() {
  const text = h("input", { type: "text", class: "fill", placeholder: "What did you eat, and about how much?", "aria-label": "What you ate" });
  const pick = h("input", { type: "file", accept: "image/*", hidden: true, "aria-label": "Picture of your food", onchange: () => { use(pick.files[0]); pick.value = ""; } });
  const send = async (picture) => {
    if (S.food.busy) return;
    if ((await tryCall("eat", { picture, text: text.value })).ok) text.value = "";
  };
  const use = async (file) => {
    if (!file) return;
    try {
      await send(await foodPicture(file));
    } catch (err) {
      toast(err.message);
    }
  };
  const status = h("div", { role: "status" });
  const form = h("form", { class: "row wrap", onsubmit: (e) => { e.preventDefault(); if (text.value.trim()) send(null); } }, text,
    h("button", { class: "btn primary" }, "Add"), btn("Choose a picture", () => pick.click()),
    btn("Use my camera", () => (S.senses.camera ? send("camera") : go("settings", { at: "senses" })), "quiet"), pick);
  const totals = h("section", { class: "macros" });
  const list = h("section", { class: "list" });
  const week = h("section");
  const goals = h("details", { class: "skill" }, h("summary", {}, "Daily goals"), h("div", { class: "row wrap after" }, MACROS.map(([k, name, unit]) =>
    h("label", { class: "macro-in" }, `${name}${unit && ", grams"}`, h("input", { type: "number", min: 0, step: 1, value: S.food.goals[k] ?? "", placeholder: "None", onchange: (e) => call("foodGoals", { [k]: e.target.value }) })))));
  const own = MACROS.map(([k, name, unit]) => [k, h("input", { type: "number", min: 0, step: 1, placeholder: "0" }), `${name}${unit && ", grams"}`]);
  const ownName = h("input", { type: "text", maxLength: 80, placeholder: "Food", "aria-label": "Food" });
  const byHand = h("details", { class: "skill" }, h("summary", {}, "Type the numbers yourself"), h("form", { class: "stack after", onsubmit: async (e) => {
    e.preventDefault();
    if ((await tryCall("foodAdd", { name: ownName.value, ...Object.fromEntries(own.map(([k, i]) => [k, i.value || 0])) })).ok) for (const i of [ownName, ...own.map(([, x]) => x)]) i.value = "";
  } }, ownName, h("div", { class: "row wrap" }, own.map(([, i, label]) => h("label", { class: "macro-in" }, label, i))), h("div", {}, h("button", { class: "btn primary" }, "Add"))));
  const el = page("Food", null, form, h("p", { class: "muted small" }, "You can also drop or paste a picture here. It is sent to Claude to work out the food and is not saved. The numbers are estimates, so change any that look off."), status, totals, list, byHand, goals, week);
  el.addEventListener("dragover", (e) => e.preventDefault());
  el.addEventListener("drop", (e) => { e.preventDefault(); use(e.dataTransfer.files[0]); });
  el.addEventListener("paste", (e) => { const f = e.clipboardData.files[0]; if (f) { e.preventDefault(); use(f); } });
  $view.append(el);

  const row = (e) => {
    const name = h("input", { type: "text", class: "fill", value: e.name, maxLength: 80, "aria-label": "Food" });
    const inputs = MACROS.map(([k, label, unit]) => [k, h("input", { type: "number", min: 0, step: 1, value: e[k] }), `${label}${unit && ", grams"}`]);
    return h("details", { class: "skill", "data-id": e.id }, h("summary", {}, h("b", {}, e.name), h("span", { class: "muted small" }, ` ${[e.portion, e.guess && "estimate"].filter(Boolean).join(", ")}`), h("div", { class: "muted small" }, foodNumbers([e]))),
      h("div", { class: "stack after" }, name, h("div", { class: "row wrap" }, inputs.map(([, i, label]) => h("label", { class: "macro-in" }, label, i))),
        h("div", { class: "row wrap" }, h("span", { class: "muted small" }, "Portion"), [["Half", 0.5], ["1½ times", 1.5], ["Double", 2]].map(([n, by]) => btn(n, () => { for (const [k, i] of inputs) i.value = Math.round(e[k] * by); }, "quiet"))),
        h("div", { class: "row wrap" }, btn("Save", async () => {
          const r = list.querySelector(`[data-id="${e.id}"]`);
          if (r) r.open = false;
          await call("foodUpdate", e.id, { name: name.value, ...Object.fromEntries(inputs.map(([k, i]) => [k, i.value])) });
        }, "primary"), btn("Remove", () => call("foodRemove", e.id), "quiet"))));
  };
  let shown = "";
  refresh = () => {
    const today = eatenOn(localDay());
    status.replaceChildren(...(S.food.busy ? [h("p", { class: "row muted" }, h("span", { class: "dot running" }), "Working out the macros")] : !S.hasKey ? [needsKey()] : []));
    totals.replaceChildren(...MACROS.map(([k, name, unit]) => {
      const n = foodTotal(today, k);
      const goal = S.food.goals[k];
      return h("div", {}, h("span", { class: "muted small" }, name), h("b", {}, `${n.toLocaleString()}${unit}`), h("span", { class: "muted small" }, goal ? `of ${goal.toLocaleString()}${unit}` : "no goal set"),
        svg("svg", { class: "meter", viewBox: "0 0 100 6", preserveAspectRatio: "none", "aria-hidden": "true" }, svg("rect", { width: 100, height: 6 }), svg("rect", { class: "value", width: goal ? Math.min(1, n / goal) * 100 : 0, height: 6 })));
    }));
    // Someone may be typing in an open row, so the list is only drawn again when the food or the day changes.
    const now = JSON.stringify([localDay(), S.food.eaten]);
    if (now === shown) return;
    shown = now;
    const open = [...list.querySelectorAll("details[open]")];
    list.replaceChildren(h("h2", {}, "Today"), ...(today.length ? today.map((e) => {
      const same = open.find((d) => d.dataset.id === e.id);
      return same ?? row(e);
    }) : [h("p", { class: "empty" }, "Nothing added yet today.")]));
    const past = [...Map.groupBy(S.food.eaten.filter((e) => e.day < localDay()), (e) => e.day)].sort((a, b) => b[0].localeCompare(a[0]));
    week.replaceChildren(...(past.length ? [h("h2", {}, "Last 7 days"), h("table", {}, h("thead", {}, h("tr", {}, h("th", {}, "Day"), MACROS.map(([, n]) => h("th", { class: "num" }, n)))),
      h("tbody", {}, past.map(([d, eaten]) => h("tr", {}, h("td", {}, showDay(d)), MACROS.map(([k, , unit]) => h("td", { class: "num" }, `${foodTotal(eaten, k).toLocaleString()}${unit}`))))))] : []));
  };
  refresh();
}

/** Today's food in one line for Home. */
function foodLine() {
  const today = eatenOn(localDay());
  const goal = S.food.goals.calories;
  return h("button", { type: "button", class: "food-line", onclick: () => go("food") }, icon("food", 18), h("span", {}, S.food.busy ? "Working out the macros" : today.length
    ? `${foodNumbers(today)}${goal ? `. Goal ${goal.toLocaleString()} calories` : ""}` : "Add what you ate, or a picture of it"));
}
