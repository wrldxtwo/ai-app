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
  ["Look at my screen", "tells you about what's on it, once you allow that below"],
  ["Make me a skill that plans my week", "then “run” and its name"],
  ["Offload my card", "copies footage from a camera card"],
  ["Stop", "ends whatever it's saying"],
];

function viewSettings(detail) {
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
      `The microphone stays on while Homebase runs. Speech is understood on this computer and never recorded. When you ask the main agent something, only the words go to ${thinker()}.${v.toGet ? ` Turning this on downloads ${megabytes(v.toGet)} once.` : ""}`,
      check("Listen for the wake word", v.on || v.starting, (on) => call("voiceSet", { on }))),
    row("Read typed answers aloud", "It always answers out loud when you speak to it. This also reads the answers to what you type.", check("Read typed answers aloud", v.aloud, (on) => call("voiceSet", { aloud: on }))),
    row("Greet me when it opens", "Says hello and how many tasks are open. Needs listening to be on.", check("Greet me when it opens", v.greet, (on) => call("voiceSet", { greet: on }))),
    row("Wake word", `You can also press ${v.keys} and just talk.`,
      h("select", { "aria-label": "Wake word", onchange: (e) => call("voiceSet", { name: e.target.value }) }, v.names.map((n) => h("option", { value: n, selected: n === v.name }, capital(n))))),
    row("Hold to talk", v.holdProblem ?? "Hold this key, speak, and let go to send. While voice is on, other programs don't get this key.",
      h("select", { "aria-label": "Hold to talk", onchange: (e) => call("voiceSet", { holdKey: e.target.value || null }) }, [["", "Off"], ...v.holdKeys.map((k) => [k, k])].map(([k, n]) => h("option", { value: k, selected: k === (v.holdKey ?? "") }, n)))),
    h("ul", { class: "say" }, SAY.map(([say, does]) => h("li", {}, h("b", {}, `“${say}”`), ` ${does}`))));

  const senseRows = (v, s) => {
    const allow = (k, name) => check(name, s[k], (on) => call("sensesSet", { [k]: on }));
    return section("Eyes and ears",
      s.problem && h("div", { class: "notice warn after" }, h("p", {}, s.problem)),
      h("p", { class: "muted small after" }, "All off until you turn them on. Homebase can look and listen, but it can't click or type for you. Looking uses whatever the agents think with, below."),
      row("Look at my screen", "Takes one picture when you ask about your screen. Everything visible in it is sent to Claude, so close anything private first. The picture isn't saved.", allow("screen", "Look at my screen")),
      row("Look through my camera", "Takes one picture when you ask, then turns the camera off again. It's sent to Claude and isn't saved.", allow("camera", "Look through my camera")),
      row("Hear what my computer plays", `Turns videos, music and calls into words on this computer, keeps the last 15 minutes in memory, and never saves them. The words go to Claude only when you ask about them. Tell people on a call before you use this.${v.toListen ? ` Turning this on downloads ${megabytes(v.toListen)} once.` : ""}`, allow("sound", "Hear what my computer plays")));
  };

  const skillRows = (all) => section("Skills",
    h("p", { class: "muted small after" }, "Steps the main agent follows the same way every time. Say “make me a skill that…”, or write one here. Say “run” and its name to start it."),
    ...all.map((s) => h("details", { class: "skill" }, h("summary", {}, h("b", {}, s.name), h("span", { class: "muted small" }, ` ${s.when}`)), skillForm(s))),
    h("details", { class: "skill" }, h("summary", {}, "Add a skill"), skillForm({ name: "", when: "", text: "" })),
    h("p", { class: "muted small after" }, "Say or type “offload my card” to copy footage from a camera card into your Videos folder. The card is never changed."));
  const skillForm = (s) => {
    const name = h("input", { type: "text", value: s.name, maxLength: 40, placeholder: "Name", "aria-label": "Name of the skill" });
    const when = h("input", { type: "text", value: s.when, maxLength: 200, placeholder: "When to use it", "aria-label": "When to use the skill" });
    const text = h("textarea", { rows: 7, value: s.text, placeholder: "The steps, one on each line", "aria-label": "Steps of the skill" });
    return h("div", { class: "stack after" }, name, when, text, h("div", { class: "row wrap" },
      btn("Save skill", async () => (await tryCall("saveSkill", { id: s.id, name: name.value, when: when.value, text: text.value })).ok && toast("Skill saved."), "primary"),
      s.id && btn("Run it", async () => (await tryCall("send", `Run my skill called ${s.name}.`)).ok && go("home")),
      s.id && confirmBtn("Delete", "Delete this skill?", () => call("removeSkill", s.id))));
  };

  const agentRows = () => section("Agents",
    row("Think with", S.settings.brain === "jarvis" ? "OpenJarvis thinks on this computer, for free. What you say stays here, except web searches. It is slower and makes more mistakes than Claude, and it can't look at pictures." : "Your own Claude Code uses your Claude plan's limits. An API key is billed by use. Either way, what the agents work on is sent to Claude. OpenJarvis is free and stays on this computer.",
      h("select", { "aria-label": "Think with", onchange: (e) => call("setBrain", e.target.value) }, [["key", "Claude API key"], ["code", "My Claude Code"], ["jarvis", "OpenJarvis (this computer)"]].map(([v, n]) => h("option", { value: v, selected: v === (S.settings.brain ?? "key") }, n)))),
    S.settings.brain === "code" && row("Claude Code", S.code.signedIn ? "Installed and signed in on this computer." : S.code.installed ? "Installed, but not signed in. Open Claude Code, sign in there, then check again." : "Not installed on this computer. Install it from Anthropic, sign in there, then check again.",
      !S.code.installed && btn("How to install", () => call("openCodeSite")), btn("Check again", () => call("checkCode"), "quiet")),
    S.settings.brain === "jarvis" && row("OpenJarvis", S.jarvis.starting ? "Starting. This can take a minute." : S.jarvis.ready ? "Running on this computer." : S.jarvis.installed ? (S.jarvis.problem ?? "Not running yet.") : "Not installed on this computer.",
      S.jarvis.models.length > 1 && h("select", { "aria-label": "OpenJarvis model", onchange: (e) => call("setJarvisModel", e.target.value) }, S.jarvis.models.map((m) => h("option", { value: m, selected: m === S.jarvis.model }, m))),
      S.jarvis.models.length === 1 && h("span", { class: "muted small" }, S.jarvis.model),
      !S.jarvis.installed && btn("How to install", () => call("openJarvisSite")), !S.jarvis.starting && btn("Check again", () => call("checkJarvis"), "quiet")),
    S.apiKey
      ? row("Claude API key", "Saved and encrypted by Windows for your account.", confirmBtn("Remove key", "Remove the key?", () => call("forgetKey")))
      : row("Claude API key", "The agents use this to think. It is billed by use, separately from a Claude subscription. You can set a spending limit where you create the key.", btn("Get a key", () => call("openKeySite")), key, save),
    row("Let the main agent read my accounts", `It can then answer questions about your calendar, email and social accounts. What it reads is sent to ${thinker()}. It can't send, post or change anything.`,
      check("Let the main agent read my accounts", S.settings.accountsConsent, (on) => call("allowAccounts", on))),
    S.settings.brain !== "jarvis" && row("Main agent", "The one you talk to.", pick("mainModel")),
    S.settings.brain !== "jarvis" && row("Helpers", "Research, App ideas and Money.", pick("helperModel")));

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
    if (body.contains(at) && (at === key || at === pageName || at.closest("details.skill")?.open || at.type === "range")) return;
    // Rebuilding would close an open menu, so it happens only when something shown here changed.
    const now = JSON.stringify([{ ...S.senses, using: 0 }, S.design, S.settings, S.hud, S.hasKey, S.apiKey, S.code, S.jarvis, S.skills, S.opensAtStartup, { ...S.voice, state: 0, heard: 0, progress: 0 }]);
    if (now === drawn) return;
    drawn = now;
    const top = $view.scrollTop;
    body.replaceChildren(changeRows(S.design), voiceRows(S.voice), senseRows(S.voice, S.senses), agentRows(), skillRows(S.skills), lookRows(S.hud), tabRows(S.design), ringRows(),
      h("p", { class: "muted small after" }, `Version ${S.version}. Closing the window keeps your helpers working. To quit, right-click the ring or orb.`));
    $view.scrollTop = top;
  };
  refresh();
  const title = { voice: "Voice", senses: "Eyes and ears" }[detail?.at];
  if (title) [...body.querySelectorAll("h2")].find((x) => x.textContent === title).scrollIntoView();
}
