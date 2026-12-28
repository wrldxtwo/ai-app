"use strict";
// The five tabs, and the screens that open over them.

/** Makes an element. Text is always added as text, never as markup. */
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k in el && typeof v !== "string") el[k] = v;
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  el.append(...children.flat(3).filter((c) => c != null && c !== false));
  return el;
}
const btn = (text, onclick, kind = "", more = {}) => h("button", { type: "button", class: `btn ${kind}`, onclick, ...more }, text);
const round = (name, label, onclick, kind = "") => h("button", { type: "button", class: `round ${kind}`, "aria-label": label, onclick }, icon(name, 18));

/** The small part of Markdown the agents use. */
function md(text) {
  const inline = (s) => {
    const out = [];
    let at = 0;
    for (const m of s.matchAll(/\*\*(.+?)\*\*|\[([^\]]+)\]\((https:\/\/[^\s()]+)\)|(https:\/\/[^\s<>)\]]+)/g)) {
      out.push(s.slice(at, m.index), m[1] ? h("strong", {}, m[1]) : h("a", { href: m[3] ?? m[4], target: "_blank", rel: "noopener" }, m[2] ?? m[4]));
      at = m.index + m[0].length;
    }
    return [...out, s.slice(at)];
  };
  const root = h("div", { class: "md" });
  let list = null;
  for (const line of text.split("\n")) {
    const item = /^\s*([-*]|\d+[.)])\s+(.*)/.exec(line);
    if (item) {
      const kind = /\d/.test(item[1]) ? "OL" : "UL";
      if (list?.tagName !== kind) root.append((list = h(kind)));
      list.append(h("li", {}, inline(item[2])));
    } else if (line.trim()) {
      list = null;
      root.append(/^#+\s/.test(line) ? h("h3", {}, inline(line.replace(/^#+\s/, ""))) : h("p", {}, inline(line)));
    }
  }
  return root;
}

const showTime = (t) => new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const dayOf = (iso) => new Date(`${iso}T12:00:00`);
const plusDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return localDay(d); };
function showDay(iso) {
  if (iso === plusDays(0)) return "Today";
  if (iso === plusDays(1)) return "Tomorrow";
  return dayOf(iso).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
}
const isLate = (t) => !t.done && !!t.due && t.due < localDay();
const byDue = (a, b) => (a.due || "9").localeCompare(b.due || "9") || a.at - b.at;
const openTasks = () => S.tasks.filter((t) => !t.done).sort(byDue);
const addTask = (text, due = "") => Store.put("tasks", { id: newId(), text: String(text).trim(), due, done: false, doneAt: 0, at: Date.now() });

// ---------- home ----------

function viewHome() {
  const root = h("div", { class: "home" });
  const facts = Object.fromEntries([["tl", () => go("day")], ["tr", () => go("tasks")], ["bl", openHelpers], ["br", () => go("day", "email")]].map(([at, onclick]) =>
    [at, h("button", { type: "button", class: `fact ${at}`, onclick })]));
  const stage = h("button", { type: "button", class: "stagebox", "aria-label": "Stop speaking", onclick: () => (S.voice.state === "speaking" ? Voice.stop() : Look.appear()) }, Look.core, Look.holo);
  const chat = h("div", { class: "chat", "aria-label": "Conversation with the main agent" });
  const box = h("textarea", { id: "ask", rows: 1, placeholder: "Ask for anything", "aria-label": "Ask for anything", enterkeyhint: "send" });
  const fit = () => { box.style.height = "auto"; box.style.height = `${Math.min(box.scrollHeight, 130)}px`; };
  const send = async () => {
    const text = box.value.trim();
    if (S.busy || !text || !(await Agent.send(text))) return;
    box.value = draft.ask = "";
    fit();
  };
  box.value = draft.ask;
  box.addEventListener("input", () => { draft.ask = box.value; fit(); });
  box.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    send();
  });
  const action = h("span");
  root.append(h("div", { class: "around" }, stage, Object.values(facts)), chat, h("div", { class: "composer" }, box, action, round("settings", "Settings", openSettings)));

  const fact = (el, big, small, warn) => {
    el.replaceChildren(h("b", {}, big), small);
    el.classList.toggle("warn", !!warn);
  };
  const drawFacts = () => {
    const next = S.events?.find((e) => e.day === localDay() && !e.allDay && e.end > Date.now()) ?? S.events?.find((e) => e.day === localDay() && e.allDay);
    if (next) fact(facts.tl, next.title, next.allDay ? "All day" : showTime(next.start));
    else fact(facts.tl, S.events ? "Free" : "Calendar", S.events ? "for the rest of today" : S.eventsError ? "Can't be reached" : "Checking");
    const open = openTasks();
    const late = open.filter(isLate).length;
    fact(facts.tr, open.length ? `${open.length} open` : "All done", late ? `${late} late` : open.length === 1 ? "task" : "tasks", late);
    const running = S.jobs.filter((j) => j.status === "running");
    fact(facts.bl, running.length ? `${running.length} working` : "Helpers", running.at(-1)?.title ?? "Nothing running");
    const unread = S.mail?.filter((m) => m.unread).length;
    fact(facts.br, S.mail ? `${unread} unread` : "Email", S.mail ? "in your newest mail" : S.mailError ? "Can't be reached" : "Checking");
  };
  const live = h("div", { class: "msg muted" });
  const starter = () => h("div", { class: "starter" }, h("h1", {}, hello()),
    ["What should I do first today?", "Look something up for me", "Give me ideas to improve this app"].map((t) => btn(t, () => { box.value = draft.ask = t; box.focus(); })));
  const drawChat = () => {
    root.classList.toggle("chatting", S.chat.length > 0);
    const atEnd = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 90 || !chat.childElementCount;
    chat.replaceChildren(...S.chat.map((m) => m.who === "helper"
      ? h("div", { class: "msg helper" }, h("button", { type: "button", class: "link", onclick: () => openHelpers(m.jobId) }, m.text), " went to a helper")
      : h("div", { class: `msg ${m.who}` }, m.who === "you" ? m.text : md(m.text))));
    if (!S.chat.length && !S.busy) chat.append(starter());
    if (S.error) chat.append(h("div", { class: "row between" }, h("p", {}, S.error), btn("Try again", Agent.retry)));
    if (S.busy) chat.append(live);
    drawLive();
    action.replaceChildren(S.busy ? round("close", "Stop", Agent.stop) : round("up", "Send", send, "go"));
    if (atEnd) requestAnimationFrame(() => (chat.scrollTop = chat.scrollHeight));
  };
  const drawLive = () => {
    if (S.busy) live.replaceChildren(S.live ? md(S.live) : "Working on it");
  };
  show(root);
  Look.run();
  requestAnimationFrame(fit);
  return (what) => {
    if (what === "live") return drawLive();
    if (what === "voice") return;
    drawFacts();
    if (["tab", "start", "chat", "tasks"].includes(what)) drawChat();
  };
}
const hello = () => { const n = new Date().getHours(); return n < 5 ? "Hello" : n < 12 ? "Good morning" : n < 18 ? "Good afternoon" : "Good evening"; };

// ---------- tasks ----------

function taskRow(t) {
  const flip = () => Store.put("tasks", { ...t, done: !t.done, doneAt: t.done ? 0 : Date.now() });
  return h("div", { class: `task${t.done ? " done" : ""}` },
    h("button", { type: "button", class: "tick", role: "checkbox", "aria-checked": String(t.done), "aria-label": t.text, onclick: flip }, h("i")),
    h("button", { type: "button", class: "text", onclick: () => editTask(t) }, t.text),
    t.due && !t.done && h("span", { class: `due${isLate(t) ? " late" : ""}` }, isLate(t) ? `Late, ${showDay(t.due)}` : showDay(t.due)));
}
function editTask(t) {
  const text = h("textarea", { id: "edit-text", rows: 3, "aria-label": "Task" });
  text.value = t.text;
  const due = h("input", { id: "edit-due", type: "date", "aria-label": "Date", value: t.due });
  const save = () => {
    if (!text.value.trim()) return;
    Store.put("tasks", { ...(S.tasks.find((x) => x.id === t.id) ?? t), text: text.value.trim(), due: due.value });
    closeOver();
  };
  openOver("Task", h("div", { class: "in" }, text, h("div", { class: "row" }, due, btn("No date", () => (due.value = ""), "quiet")),
    h("div", { class: "row between" }, btn("Save", save, "primary"), btn("Delete", () => {
      const gone = S.tasks.find((x) => x.id === t.id) ?? t;
      Store.drop("tasks", t.id);
      closeOver();
      toast("Task deleted.", "Undo", () => Store.put("tasks", gone));
    }, "quiet"))));
}
function viewTasks() {
  const text = h("input", { id: "new-task", type: "text", placeholder: "Add a task", "aria-label": "Add a task", enterkeyhint: "done" });
  const date = h("input", { id: "new-due", type: "date", "aria-label": "Another date" });
  text.value = draft.task;
  let due = "";
  const quick = [["No date", ""], ["Today", plusDays(0)], ["Tomorrow", plusDays(1)]].map(([label, day]) => {
    const b = btn(label, () => { due = day; date.value = ""; press(); });
    b.day = day;
    return b;
  });
  const press = () => quick.forEach((b) => b.setAttribute("aria-pressed", String(!date.value && b.day === due)));
  date.addEventListener("change", () => { due = date.value; press(); });
  const add = () => {
    if (!text.value.trim()) return text.focus();
    addTask(text.value, due);
    text.value = draft.task = due = date.value = "";
    press();
  };
  text.addEventListener("input", () => (draft.task = text.value));
  text.addEventListener("keydown", (e) => e.key === "Enter" && !e.isComposing && add());
  press();
  const open = h("section");
  const done = h("section");
  show(h("div", { class: "page" }, h("h1", {}, "Tasks"),
    h("section", {}, h("div", { class: "addtask" }, text, btn("Add", add, "primary")), h("div", { class: "when" }, quick, date)), open, done));
  let all = false;
  const draw = () => {
    const list = openTasks();
    open.replaceChildren(...(list.length ? list.map(taskRow) : [h("p", { class: "empty" }, "Nothing to do. Add a task above, or ask the main agent to add one.")]));
    const finished = S.tasks.filter((t) => t.done).sort((a, b) => b.doneAt - a.doneAt);
    done.replaceChildren(...(finished.length ? [h("h2", {}, `Done (${finished.length})`), ...(all ? finished : finished.slice(0, 5)).map(taskRow),
      !all && finished.length > 5 ? btn("Show all", () => { all = true; draw(); }, "quiet") : ""] : []));
  };
  return (what) => ["tab", "start", "tasks"].includes(what) && draw();
}

// ---------- calendar and email ----------

function viewDay(which = "events") {
  let kind = which === "email" ? "mail" : "events";
  const seg = h("div", { class: "seg" });
  const body = h("section");
  show(h("div", { class: "page" }, seg, body));
  const pick = (k) => { kind = k; draw(); };
  const draw = () => {
    seg.replaceChildren(...[["events", "Calendar"], ["mail", "Email"]].map(([k, label]) => h("button", { type: "button", "aria-pressed": String(k === kind), onclick: () => pick(k) }, label)));
    const items = S[kind];
    const failed = S[`${kind}Error`];
    const parts = [];
    if (failed) parts.push(h("p", {}, failed), h("div", { class: "row wrap" }, btn("Try again", () => Accounts.load(kind)), h("a", { href: "https://claude.ai/settings/connectors", target: "_blank", rel: "noopener", class: "small" }, "Open connector settings")));
    else if (!items) parts.push(h("p", { class: "empty" }, "Loading"));
    if (items && kind === "events") {
      let day = "";
      for (const e of items) {
        // Something that began before today still shows, under today.
        const on = e.day < localDay() ? localDay() : e.day;
        if (on !== day) parts.push(h("h2", {}, showDay((day = on))));
        parts.push(h("div", { class: "line event" }, h("span", { class: "muted" }, e.allDay ? "All day" : showTime(e.start)), h("div", {}, e.title, e.where && h("div", { class: "muted small" }, e.where))));
      }
      if (!items.length) parts.push(h("p", { class: "empty" }, "Nothing in the next two weeks."));
    }
    if (items && kind === "mail") {
      parts.push(...items.map((m) => h("button", { type: "button", class: `line${m.unread ? " unread" : ""}`, onclick: () => openLetter(m) },
        h("span", { class: "row between small muted" }, h("span", { class: "cut" }, m.from), h("span", {}, when(m.date))), h("b", {}, m.subject), h("span", { class: "cut small muted" }, m.snippet))));
      if (!items.length) parts.push(h("p", { class: "empty" }, "Your inbox is empty."));
    }
    body.replaceChildren(...parts);
  };
  Accounts.load("events");
  Accounts.load("mail");
  return (what) => ["tab", "events", "mail"].includes(what) && draw();
}
const when = (t) => (!t ? "" : localDay(new Date(t)) === localDay() ? showTime(t) : new Date(t).toLocaleDateString([], { month: "short", day: "numeric" }));
async function openLetter(m) {
  const body = h("div", { class: "in" }, h("p", { class: "muted" }, "Loading"));
  openOver(m.subject, body);
  try {
    const all = await Accounts.letter(m.id);
    body.replaceChildren(...all.map((x) => h("section", {}, h("p", { class: "muted small" }, `${x.from}, ${when(x.date)}`), h("div", { class: "letter" }, x.text))));
  } catch (err) {
    body.replaceChildren(h("p", {}, err.message));
  }
}

// ---------- videos ----------

let library = null;
function viewVideos() {
  const grid = h("div", { class: "videos" });
  show(h("div", { class: "page" }, h("h1", {}, "Videos"), grid));
  const draw = () => grid.replaceChildren(...library.map((v) => h("button", { type: "button", class: "video", onclick: () => watch(v) }, h("img", { src: `videos/${v.file}.jpg`, alt: "", loading: "lazy" }), v.title)));
  if (library) draw();
  else fetch("videos/videos.json").then((r) => r.json()).then((v) => { library = v; draw(); }).catch(() => grid.replaceChildren(h("p", { class: "empty" }, "The videos could not be loaded.")));
  return () => {};
}
/** Fetches the whole video first: iPhones only play a file from a server that can hand it over in pieces. */
async function watch(v) {
  Voice.stop();
  const bar = h("progress", { max: 1, value: 0 });
  const note = h("p", {}, "Loading");
  const wait = h("div", { class: "wait" }, note, bar);
  const stop = new AbortController();
  let url = "";
  openOver(v.title, wait, { kind: "watch", closed: () => { stop.abort(); URL.revokeObjectURL(url); } });
  try {
    const res = await fetch(`videos/${v.file}.mp4`, { signal: stop.signal });
    if (!res.ok) throw new Error(String(res.status));
    const parts = [];
    let got = 0;
    for (const reader = res.body.getReader(); ; ) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      bar.value = (got += value.length) / v.size;
    }
    url = URL.createObjectURL(new Blob(parts, { type: "video/mp4" }));
    const player = h("video", { controls: true, playsInline: true, loop: false, src: url, poster: `videos/${v.file}.jpg` });
    wait.replaceWith(player);
    player.play().catch(() => {}); // the phone may want a press on play first
  } catch {
    if (!stop.signal.aborted) wait.replaceChildren(h("p", {}, "The video could not be loaded."), btn("Try again", () => watch(v)));
  }
}

// ---------- Spanish ----------

const Spanish = (() => {
  const EVERY = 2 * 3600e3;
  const BATCH = 5;
  let busy = false;
  const speak = async (text, slow) => {
    if (!(await Voice.say(text, { lang: "es-MX", rate: slow ? 0.7 : 0.95 }))) toast("This phone has no voice to use here.");
  };
  async function more() {
    if (busy) return;
    const have = new Set(S.words.map((w) => w.es.toLowerCase()));
    let fresh = BUILT_IN.filter((w) => !have.has(w.es.toLowerCase())).slice(0, BATCH);
    if (!fresh.length) {
      busy = true;
      try {
        const sample = await Agent.getSample();
        const made = await sample.json(`Give 8 useful everyday Latin American Spanish words or phrases for an English speaker who already knows the ones below. Go slightly beyond their level and include nouns with their article. Answer only with a JSON array of {"es","en","example","exampleEn"}. Do not repeat any of these:\n${[...have].join("\n")}`);
        fresh = made.filter((w) => ["es", "en", "example", "exampleEn"].every((k) => typeof w?.[k] === "string") && !have.has(w.es.toLowerCase())).slice(0, BATCH);
      } catch (err) {
        toast(Agent.problem(err));
      }
      busy = false;
    }
    const at = Date.now();
    fresh.forEach(({ es, en, example, exampleEn }, i) => Store.put("words", { id: newId(), es, en, example, exampleEn, known: false, at: at - i }));
  }
  /** New words every couple of hours, the next time the app is open. */
  const tick = () => {
    if (S.ready && Date.now() - Math.max(0, ...S.words.map((w) => w.at)) > EVERY) more();
  };
  return { speak, more, tick };
})();
function viewSpanish() {
  let current = null;
  let quiz = false;
  let shown = false;
  const stage = h("section", { class: "word-now" });
  const list = h("section");
  show(h("div", { class: "page" }, h("h1", {}, "Spanish"), stage, list));
  const pick = (id) => { current = id; shown = false; draw(); };
  const learn = () => S.words.filter((w) => !w.known).sort((a, b) => b.at - a.at);
  const know = (w, known) => Store.put("words", { ...w, known });
  const next = () => {
    const all = learn();
    const to = all[(all.findIndex((x) => x.id === current) + 1) % all.length];
    if (to) pick(to.id);
  };
  const row = (w) => h("div", { class: "word" }, round("play", `Hear ${w.es}`, () => Spanish.speak(w.es)),
    h("button", { type: "button", class: "link", onclick: () => { pick(w.id); document.getElementById("view").scrollTop = 0; } }, h("div", { class: "es", lang: "es" }, w.es), !(quiz && !w.known) && h("div", { class: "muted small" }, w.en)),
    btn(w.known ? "Practice" : "I know it", () => know(w, !w.known), "quiet"));
  const draw = () => {
    const all = learn();
    const w = S.words.find((x) => x.id === current) ?? all[0];
    current = w?.id ?? null;
    const hide = quiz && !shown;
    stage.replaceChildren(...(w ? [
      h("div", { class: "es", lang: "es" }, w.es),
      hide ? btn("Show meaning", () => { shown = true; draw(); }) : h("div", { class: "en" }, w.en),
      h("div", { class: "ex", lang: "es" }, w.example), !hide && h("div", { class: "muted" }, w.exampleEn),
      h("div", { class: "row wrap" }, btn("Hear it", () => Spanish.speak(w.es), "primary"), btn("Slowly", () => Spanish.speak(w.es, true)), btn("Hear the sentence", () => Spanish.speak(w.example)), btn("Next word", next)),
    ].filter(Boolean) : [h("p", { class: "empty" }, S.ready ? "You know every word here. Get some new ones." : "Loading")]));
    const known = S.words.filter((x) => x.known);
    list.replaceChildren(h("div", { class: "row between wrap" }, h("h2", {}, `Learning (${all.length})`), h("div", { class: "row" }, btn(quiz ? "Show meanings" : "Quiz me", () => { quiz = !quiz; shown = false; draw(); }, "quiet"), btn("New words", Spanish.more))),
      ...all.map(row), ...(known.length ? [h("h2", {}, `Words you know (${known.length})`), ...known.map(row)] : []));
  };
  Spanish.tick();
  return (what) => ["tab", "start", "words"].includes(what) && draw();
}

// ---------- over the tabs ----------

function openHelpers(at) {
  const list = h("div", { class: "in" });
  const open = new Set([at]);
  const words = { running: "Working", done: "Done", failed: "Didn't finish", stopped: "Stopped" };
  const draw = () => list.replaceChildren(
    h("p", { class: "muted" }, "The main agent gives these jobs out and reads the reports. Helpers work while Homebase is open on your phone."),
    btn("Get ideas for this app", () => Agent.start("ideas", "Ideas for Homebase", "Suggest new ways to improve Homebase.")),
    ...[...S.jobs].reverse().map((j) => h("details", { class: "job", open: open.has(j.id), ontoggle: (e) => (e.target.open ? open.add(j.id) : open.delete(j.id)) },
      h("summary", {}, h("span", {}, j.title, h("div", { class: "muted small" }, HELPERS[j.agent]?.name ?? "")), h("span", { class: "muted small" }, words[j.status])),
      h("div", { class: "body" }, j.report ? md(j.report) : h("p", { class: "muted" }, "The report will show here."),
        j.sources?.length ? h("div", {}, h("h3", {}, "Sources"), j.sources.map((s) => h("p", { class: "small md" }, h("a", { href: s.url, target: "_blank", rel: "noopener" }, s.title)))) : "",
        ["failed", "stopped"].includes(j.status) && btn("Start again", () => Agent.again(j.id))))));
  draw();
  openOver("Helpers", list, { update: (what) => what === "jobs" && draw() });
}
const THEMES = ["rain", "blue", "cyan", "violet", "green", "amber"];
function openSettings() {
  const body = h("div", { class: "in" });
  const flip = (key, title, about) => h("label", { class: "setting" }, h("span", {}, title, h("p", {}, about)), h("input", { id: `set-${key}`, type: "checkbox", checked: S.set[key], onchange: (e) => Store.settings({ [key]: e.target.checked }) }));
  const draw = () => body.replaceChildren(
    flip("speak", "Read answers out loud", "The main agent speaks its answers. Press the head to stop it."),
    flip("accounts", "Main agent may read my calendar and email", "It only looks, and only when you ask about them. It can't send or book anything."),
    h("div", { class: "setting" }, "Color", h("div", { class: "swatches" }, THEMES.map((t) => h("button", { type: "button", "data-theme": t, "aria-label": t, "aria-pressed": String(S.set.theme === t), onclick: () => Store.settings({ theme: t }) })))),
    h("div", { class: "setting" }, h("span", {}, "Conversation", h("p", {}, "Clears what you and the main agent said.")), btn("Clear", (e) => {
      if (e.target.textContent === "Clear") return void (e.target.textContent = "Clear it all?");
      for (const m of [...S.chat]) Store.drop("chat", m.id);
      e.target.textContent = "Cleared";
    })));
  draw();
  openOver("Settings", body, { update: (what) => what === "set" && draw() });
}
