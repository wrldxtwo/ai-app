"use strict";
// The Settings tab. Loaded before app.js, whose helpers it uses.

/** A theme color as the hex value a color box needs. */
const hexOf = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

const SAY = [
  ["Hide the social tab", "or “make the text bigger”, “make it red”, then “undo”"],
  ["Good morning", "your day in a few sentences"],
  ["Open my calendar", "or any other tab"],
  ["Remind me to call Mom tomorrow", "adds a task"],
  ["Mark call Mom as done", "finishes a task"],
  ["How do you say thank you in Spanish?", "then “slower” or “next word”"],
  ["Play Mail From Tomorrow", "opens a video"],
  ["Research heat pumps", "starts the helper"],
  ["How's my computer?", "reads the stats"],
  ["Hide, or open the ring", "moves Homebase out of the way or back"],
  ["Stop", "ends whatever it's saying"],
];

function viewSettings() {
  const key = h("input", { type: "password", placeholder: "Paste your API key", "aria-label": "Claude API key" });
  const save = btn("Save key", async () => {
    save.disabled = true;
    if ((await tryCall("saveKey", key.value)).ok) {
      key.value = "";
      toast("Key saved. The agents are ready.");
    }
    save.disabled = false;
  }, "primary");
  const pageName = h("input", { type: "text", placeholder: "Name of a new page", "aria-label": "Name of a new page" });
  const addPage = btn("Add page", async () => {
    const r = await tryCall("savePage", { name: pageName.value });
    if (!r.ok) return;
    S = await api.call("state");
    go(r.value, { edit: true });
  });
  const body = h("div", { class: "settings" });
  $view.append(page("Settings", null, body));

  const NAMES = { "claude-opus-5-6": "Claude Opus 5.6", "claude-sonnet-5-6": "Claude Sonnet 5.6 (costs about half)" };
  const pick = (which) => h("select", { "aria-label": which, onchange: (e) => call("setModel", which, e.target.value) },
    S.models.map((m) => h("option", { value: m, selected: S.settings[which] === m }, NAMES[m] ?? m)));
  const row = (title, text, ...control) => h("div", { class: "setting" }, h("div", {}, h("h3", {}, title), h("p", {}, text)), h("div", { class: "row wrap" }, ...control));
  const section = (title, ...rows) => h("section", {}, h("h2", {}, title), ...rows);
  const check = (name, checked, action) => h("input", { type: "checkbox", checked, "aria-label": name, onchange: (e) => action(e.target.checked) });
  const slide = (k, name, lo, hi) => h("input", { type: "range", min: lo, max: hi, step: 4, value: S.hud[k], "aria-label": name, oninput: (e) => call("hudSet", { [k]: Number(e.target.value) }) });
  const flip = (k, name) => check(name, S.hud[k], (on) => call("hudSet", { [k]: on }));

  const design = (patch) => call("design", patch);
  const pickColor = (k, name, css) => h("label", { class: "switch muted small" },
    h("input", { type: "color", "aria-label": name, value: S.design[k] ?? hexOf(css), onchange: (e) => design({ [k]: e.target.value }) }), name);

  const changeRows = (d) => section("Change the app",
    h("p", { class: "muted after" }, "Tell Homebase what you want different, by typing or out loud."),
    h("div", { class: "row wrap after" }, btn("Tell it what to change", () => go("build"), "primary"), btn("Undo last change", () => call("designUndo"), "", { disabled: !d.canUndo }), confirmBtn("Reset the look", "Reset everything?", () => call("designReset"))));

  const tabRows = (d) => section("Tabs",
    h("p", { class: "muted small after" }, "Untick a tab to hide it. Nothing inside it is lost."),
    ...d.tabs.map((t, i) => h("div", { class: "tab-row" },
      h("input", { type: "checkbox", checked: !t.hidden, disabled: ["home", "settings"].includes(t.id), "aria-label": `Show ${t.name}`, onchange: (e) => design({ tabs: [{ id: t.id, hidden: !e.target.checked }] }) }),
      h("input", { type: "text", value: t.name, maxLength: 24, "aria-label": `Name of ${t.name}`, onchange: (e) => design({ tabs: [{ id: t.id, name: e.target.value }] }) }),
      h("button", { type: "button", class: "btn quiet", title: "Move up", "aria-label": `Move ${t.name} up`, disabled: i === 0, onclick: () => design({ tabs: [{ id: t.id, position: i - 1 }] }) }, icon("up", 16)),
      h("button", { type: "button", class: "btn quiet", title: "Move down", "aria-label": `Move ${t.name} down`, disabled: i === d.tabs.length - 1, onclick: () => design({ tabs: [{ id: t.id, position: i + 1 }] }) }, icon("down", 16)))),
    row("Open on", "The tab you see when Homebase starts.", h("select", { "aria-label": "Open on", onchange: (e) => design({ startTab: e.target.value }) }, d.tabs.filter((t) => !t.hidden).map((t) => h("option", { value: t.id, selected: t.id === d.startTab }, t.name)))),
    row("Add your own page", "A tab for notes, a plan or a list.", pageName, addPage));

  const voiceRows = (v) => section("Voice",
    v.problem && h("div", { class: "notice warn after" }, h("p", {}, v.problem)),
    row(`Listen for “${capital(v.name)}”`,
      `The microphone stays on while Homebase runs. Speech is understood on this computer and never recorded. When you ask the main agent something, only the words go to Claude.${v.toGet ? ` Turning this on downloads ${megabytes(v.toGet)} once.` : ""}`,
      check("Listen for the wake word", v.on || v.starting, (on) => call("voiceSet", { on }))),
    row("Read typed answers aloud", "It always answers out loud when you speak to it. This also reads the answers to what you type.", check("Read typed answers aloud", v.aloud, (on) => call("voiceSet", { aloud: on }))),
    row("Greet me when it opens", "Says hello and how many tasks are open. Needs listening to be on.", check("Greet me when it opens", v.greet, (on) => call("voiceSet", { greet: on }))),
    row("Wake word", `You can also press ${v.keys} and just talk.`,
      h("select", { "aria-label": "Wake word", onchange: (e) => call("voiceSet", { name: e.target.value }) }, v.names.map((n) => h("option", { value: n, selected: n === v.name }, capital(n))))),
    h("ul", { class: "say" }, SAY.map(([say, does]) => h("li", {}, h("b", {}, `“${say}”`), ` ${does}`))));

  const agentRows = () => section("Agents",
    S.hasKey
      ? row("Claude API key", "Saved and encrypted by Windows for your account.", confirmBtn("Remove key", "Remove the key?", () => call("forgetKey")))
      : row("Claude API key", "The agents use this to think. It is billed by use, separately from a Claude subscription. You can set a spending limit where you create the key.", btn("Get a key", () => call("openKeySite")), key, save),
    row("Let the main agent read my accounts", "It can then answer questions about your calendar, email and social accounts. What it reads is sent to Claude using your API key. It can't send, post or change anything.",
      check("Let the main agent read my accounts", S.settings.accountsConsent, (on) => call("allowAccounts", on))),
    row("Main agent", "The one you talk to.", pick("mainModel")),
    row("Helpers", "Research, App ideas and Money.", pick("helperModel")));

  const lookRows = (hud) => section("Look",
    row("Color", "Used by the ring, the orb and this panel.", h("div", { class: "swatches" }, hud.themes.map((t) =>
      h("button", { type: "button", "data-theme": t, title: t, "aria-label": t, "aria-pressed": String(t === hud.theme && !S.design.accent), onclick: () => design({ theme: t }) })))),
    row("Your own colors", "These replace the color above. Very dark or very light choices are adjusted so text stays readable.", pickColor("accent", "Main", "--accent"), pickColor("second", "Highlight", "--second"), pickColor("background", "Glass", "--bg")),
    row("Text size", "", h("select", { "aria-label": "Text size", onchange: (e) => design({ textSize: Number(e.target.value) }) }, [...new Set([85, 100, 110, 120, 140, S.design.textSize])].sort((a, b) => a - b).map((n) => h("option", { value: n, selected: n === S.design.textSize }, `${n}%`)))),
    row("Background", "What you see through the glass.", h("select", { "aria-label": "Background", onchange: (e) => call("hudSet", { scene: e.target.value }) },
      [["tokyo", "Tokyo in the rain"], ["clear", "My desktop"]].map(([x, n]) => h("option", { value: x, selected: hud.scene === x }, n)))),
    row("Hologram", "The face on Home that talks with you. Turned off, the clock takes its place.", flip("hologram", "Hologram")),
    row("See-through glass", "How much of your desktop shows through. Turn it down if text is hard to read.", slide("glass", "See-through glass", 0, 64)),
    row("Glass on the Claude tab", "Shows the rain behind claude.ai too. Turn it off if anything there is hard to read. Needs the Tokyo background.", flip("claudeGlass", "Glass on the Claude tab")));

  const ringRows = () => section("Ring and startup",
    row("Ring size", "You can also scroll the mouse wheel over the ring.", slide("ring", "Ring size", 360, 680)),
    row("Orb size", "The small orb you see when the ring is tucked away.", slide("orb", "Orb size", 64, 180)),
    row("Always on top", "Keeps the ring and orb above other windows.", flip("onTop", "Always on top")),
    row("Shrink when I use another app", "The ring turns into the small orb. Click the orb to open it again.", flip("autoShrink", "Shrink when I use another app")),
    row("Position", "Drag the ring or orb anywhere. This puts it back on the left.", btn("Reset position", () => call("hudReset"))),
    row("Pin to the taskbar", "Windows only lets you do this yourself. While this window is open, right-click the Homebase icon on the taskbar and choose Pin to taskbar. Right-click it later for shortcuts."),
    row("Open when the computer starts", "Homebase opens by itself after you sign in to Windows.", check("Open when the computer starts", S.opensAtStartup, (on) => call("setStartup", on))));

  let drawn = "";
  refresh = () => {
    const at = document.activeElement;
    if (body.contains(at) && (at === key || at === pageName || at.type === "range")) return;
    // Rebuilding would close an open menu, so it happens only when something shown here changed.
    const now = JSON.stringify([S.design, S.settings, S.hud, S.hasKey, S.opensAtStartup, { ...S.voice, state: 0, heard: 0, progress: 0 }]);
    if (now === drawn) return;
    drawn = now;
    const top = $view.scrollTop;
    body.replaceChildren(changeRows(S.design), voiceRows(S.voice), agentRows(), lookRows(S.hud), tabRows(S.design), ringRows(),
      h("p", { class: "muted small after" }, `Version ${S.version}. Closing the window keeps your helpers working. To quit, right-click the ring or orb.`));
    $view.scrollTop = top;
  };
  refresh();
}
