"use strict";
const api = window.homebase;
const $nav = document.getElementById("nav");
const $view = document.getElementById("view");

let S = null; // latest state from the app
let tab = "home";
let refresh = () => {}; // updates the open tab in place
const live = {}; // text being written right now, by "main" or job id
const openJobs = new Set();

// ---------- small helpers ----------

/** Builds an element. Text is always set as text, so nothing an agent writes can become markup. */
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== "list") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...kids.flat().filter((x) => x != null && x !== false));
  return el;
}
function svg(tag, props = {}, ...kids) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v);
  }
  el.append(...kids);
  return el;
}

let toastTimer;
function toast(text) {
  const t = document.getElementById("toast");
  t.textContent = text;
  t.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("on"), 5000);
}

async function call(action, ...args) {
  try {
    return await api.call(action, ...args);
  } catch (err) {
    toast(err.message);
    return undefined;
  }
}
/** Like call, but reports whether it worked, for forms that clear on success. */
async function tryCall(action, ...args) {
  try {
    return { ok: true, value: await api.call(action, ...args) };
  } catch (err) {
    toast(err.message);
    return { ok: false };
  }
}

const btn = (label, onclick, kind = "", props = {}) =>
  h("button", { class: `btn ${kind}`, type: "button", onclick, ...props }, label);

/** Asks for a second click instead of opening a dialog. */
function confirmBtn(label, sure, action) {
  let armed = false;
  const b = btn(label, () => {
    if (armed) return action();
    armed = true;
    b.textContent = sure;
    setTimeout(() => {
      armed = false;
      b.textContent = label;
    }, 3500);
  }, "quiet");
  return b;
}

const localDay = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const showDay = (iso) => new Date(`${iso}T12:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
const showTime = (ms) => new Date(ms).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
const money = (n) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const STATUS = { queued: "Waiting", running: "Working", done: "Done", failed: "Could not finish", stopped: "Stopped", paused: "Paused" };

/** Draws the simple formatting agents use: headings, lists, tables, bold, code and links. */
function md(text) {
  const inline = (s) => {
    const out = [];
    const re = /\*\*(.+?)\*\*|`([^`]+)`|\[([^\]]+)\]\((https:\/\/(?:[^\s()]|\([^\s()]*\))+)\)|(https:\/\/[^\s<>)\]]+)/g;
    let at = 0;
    for (const m of s.matchAll(re)) {
      out.push(s.slice(at, m.index));
      if (m[1]) out.push(h("strong", {}, ...inline(m[1])));
      else if (m[2]) out.push(h("code", {}, m[2]));
      else {
        const url = m[4] ?? m[5];
        const go = () => call("openWeb", url);
        out.push(h("a", { role: "link", tabindex: "0", title: url, onclick: go, onkeydown: (e) => e.key === "Enter" && go() }, m[3] ?? url));
      }
      at = m.index + m[0].length;
    }
    out.push(s.slice(at));
    return out;
  };
  const root = h("div", { class: "md" });
  const lines = text.split("\n");
  const cells = (l) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
  for (let i = 0; i < lines.length; ) {
    const l = lines[i];
    if (!l.trim()) i++;
    else if (l.startsWith("```")) {
      const body = [];
      for (i++; i < lines.length && !lines[i].startsWith("```"); i++) body.push(lines[i]);
      i++;
      root.append(h("pre", {}, h("code", {}, body.join("\n"))));
    } else if (/^#{1,6}\s/.test(l)) {
      root.append(h("h3", {}, ...inline(l.replace(/^#+\s/, ""))));
      i++;
    } else if (l.includes("|") && /^[\s|:-]+$/.test(lines[i + 1] ?? "") && lines[i + 1].includes("-")) {
      const head = cells(l);
      const rows = [];
      for (i += 2; i < lines.length && lines[i].includes("|"); i++) rows.push(cells(lines[i]));
      root.append(h("div", { class: "table" }, h("table", {},
        h("thead", {}, h("tr", {}, head.map((c) => h("th", {}, ...inline(c))))),
        h("tbody", {}, rows.map((r) => h("tr", {}, r.map((c) => h("td", {}, ...inline(c)))))))));
    } else if (/^\s*([-*]|\d+[.)])\s/.test(l)) {
      const ordered = /^\s*\d/.test(l);
      const list = h(ordered ? "ol" : "ul", ordered ? { start: parseInt(l, 10) } : {});
      for (; i < lines.length && /^\s*([-*]|\d+[.)])\s/.test(lines[i]) && /^\s*\d/.test(lines[i]) === ordered; i++)
        list.append(h("li", {}, ...inline(lines[i].replace(/^\s*([-*]|\d+[.)])\s/, ""))));
      root.append(list);
    } else {
      const body = [];
      for (; i < lines.length && lines[i].trim() && !/^(#{1,6}\s|```|\s*([-*]|\d+[.)])\s)/.test(lines[i]); i++) body.push(lines[i]);
      if (!body.length) body.push(lines[i++]);
      root.append(h("p", {}, ...inline(body.join(" "))));
    }
  }
  return root;
}

/** Text box that sends on Enter. Shift+Enter makes a new line. */
function composer(placeholder, send, label = "Send") {
  const box = h("textarea", { rows: 1, placeholder, "aria-label": placeholder });
  const fit = () => {
    box.style.height = "auto";
    box.style.height = `${Math.min(box.scrollHeight + 2, 160)}px`;
  };
  const go = async () => {
    const text = box.value.trim();
    if (!text) return;
    if ((await send(text)) !== false) {
      box.value = "";
      fit();
    }
  };
  box.addEventListener("input", fit);
  box.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      go();
    }
  });
  return h("div", { class: "composer" }, box, btn(label, go, "primary"));
}

const page = (title, lead, ...body) =>
  h("div", { class: "page" }, h("header", {}, h("div", {}, h("h1", {}, tabName(tab) ?? title), lead && h("p", {}, lead))), ...body);

const jobsOf = (agent) => S.jobs.filter((j) => j.agent === agent).reverse();
function agentStatus(agent) {
  const jobs = jobsOf(agent);
  if (jobs.some((j) => j.status === "running" || j.status === "queued")) return "running";
  return jobs.find((j) => j.status === "paused" || j.status === "failed") === jobs[0] && jobs[0] ? jobs[0].status : "";
}

/** Where the agents' work goes, for the notes about privacy. */
const thinker = () => (S.settings.brain === "jarvis" ? "OpenJarvis on this computer" : "Claude");

function needsKey() {
  return h("div", { class: "notice row between wrap" },
    h("p", { class: "fill" }, S.settings.brain === "jarvis" ? (S.jarvis.starting ? "OpenJarvis is starting. This can take a minute." : "OpenJarvis isn't ready yet. Settings shows what is missing.") : S.settings.brain === "code" ? "Claude Code isn't ready yet. Settings shows what is missing." : "The agents need a Claude API key or your own Claude Code before they can work. To talk to Claude with your normal account, use the Claude tab."),
    btn("Open Claude", () => go("claude")),
    btn("Set it up", () => go("settings"), "primary"));
}

// ---------- tabs ----------

/** The tabs in the person's own order and with their names. A hidden tab still shows while it is open. */
const tabList = () => S.design.tabs.filter((t) => !t.hidden || t.id === tab);
const tabName = (id) => S.design.tabs.find((t) => t.id === id)?.name;

const GAPS = ["tasks", "videos", "research", "pc"]; // each starts a new group in the rail
function drawNav() {
  const had = $nav.contains(document.activeElement) ? [...$nav.children].indexOf(document.activeElement) : -1;
  $nav.replaceChildren(...tabList().map(({ id, name, page }) => {
    const st = S.agents.some((a) => a.id === id) ? agentStatus(id) : "";
    return h("button", { type: "button", class: GAPS.includes(id) ? "gap" : null, title: name, "aria-label": st ? `${name}: ${STATUS[st]}` : name, "aria-current": id === tab ? "page" : null, onclick: () => go(id) },
      icon(page ? "page" : id, 17), h("span", {}, name), st && h("span", { class: `dot ${st}` }));
  }));
  if (had >= 0) $nav.children[had]?.focus();
}

document.getElementById("controls").append(...[["min", "Minimize"], ["max", "Maximize"], ["close", "Close"]].map(([what, name]) =>
  h("button", { type: "button", title: name, "aria-label": name, onclick: () => call("panel", what) }, icon(what, what === "max" ? 13 : 17))));

/** Opens a tab. Some tabs take a detail, such as which video to play. */
function go(id, detail) {
  const view = VIEWS[id] ?? (S.design.pages.some((p) => p.id === id) ? viewPage : null);
  if (!view) return;
  tab = id;
  call("tabShown", id);
  refresh = () => {};
  drawNav();
  $view.replaceChildren();
  $view.scrollTop = 0;
  view(detail);
  Rain.draw();
  placeCore(true);
  showClaude();
}

// ---------- claude ----------

/** claude.ai is a separate page laid over this pane by the main process. It can't reach anything in Homebase. */
let claudeProblem = null;
function showClaude() {
  const which = tab === "build" ? "project" : "claude";
  const box = document.getElementById("claude-page");
  if (!box || claudeProblem) return call("claudePage", null);
  const { x, y, width, height } = box.getBoundingClientRect();
  call("claudePage", { x, y, width, height }, which);
}
function viewClaude() {
  claudeProblem = null;
  const wait = h("p", { class: "muted" }, "Opening Claude");
  $view.append(h("div", { class: "claude" },
    h("div", { class: "row between" }, h("p", { class: "muted small" }, "This is claude.ai, signed in with your own account."),
      h("div", { class: "row" }, btn("Reload", () => { viewAgain(); call("reloadClaude"); }, "quiet"), btn("Open in browser", () => call("openWeb", "https://claude.ai/"), "quiet"))),
    h("div", { id: "claude-page" }, wait)));
}
const viewAgain = () => go("claude");
api.onClaudeProblem((text) => {
  claudeProblem = text;
  if (!document.getElementById("claude-page")) return;
  document.getElementById("claude-page").replaceChildren(h("div", { class: "notice" }, h("p", {}, text)));
  showClaude();
});
addEventListener("resize", () => showClaude());

// ---------- home ----------

function taskRow(t) {
  const late = t.due && !t.done && t.due < localDay();
  return h("div", { class: `task${t.done ? " done" : ""}` },
    h("input", { type: "checkbox", checked: t.done, "aria-label": `Done: ${t.text}`, onchange: (e) => call("updateTask", t.id, { done: e.target.checked }) }),
    h("span", { class: "text" }, t.text),
    t.due && h("span", { class: `due${late ? " late" : ""}` }, late ? `Late, ${showDay(t.due)}` : t.due === localDay() ? "Today" : showDay(t.due)));
}
const byDue = (a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999") || a.createdAt - b.createdAt;

function drawLive(target) {
  const el = document.getElementById(`live-${target}`);
  if (el) el.replaceChildren(...(live[target] ? [target === "main" ? md(live[target]) : live[target]] : []));
}

// ---------- tasks ----------

function viewTasks() {
  const text = h("input", { type: "text", class: "fill", placeholder: "What needs doing?", "aria-label": "Task" });
  const due = h("input", { type: "date", "aria-label": "Due date" });
  const form = h("form", { class: "row", onsubmit: async (e) => {
    e.preventDefault();
    if (text.value.trim() && (await tryCall("addTask", text.value, due.value)).ok) {
      text.value = due.value = "";
      text.focus();
    }
  } }, text, due, h("button", { class: "btn primary" }, "Add task"));
  const list = h("section", { class: "list" });
  const done = h("section");
  $view.append(page("Tasks", null, form, list, done));
  refresh = () => {
    const row = (t) => {
      const r = taskRow(t);
      if (!t.done) r.append(btn("Give to agent", async () => {
        if ((await tryCall("send", `Please work on this task from my list: "${t.text}" (task id ${t.id}).`)).ok) go("home");
      }));
      r.append(btn("Delete", () => call("removeTask", t.id), "quiet"));
      return r;
    };
    const open = S.tasks.filter((t) => !t.done).sort(byDue);
    list.replaceChildren(...(open.length ? open.map(row) : [h("p", { class: "empty" }, "No open tasks. Add one above, or ask the main agent to add it for you.")]));
    const fin = S.tasks.filter((t) => t.done).sort((a, b) => b.doneAt - a.doneAt);
    done.replaceChildren(...(fin.length ? [h("h2", {}, "Done"), h("div", { class: "list" }, fin.slice(0, 50).map(row))] : []));
  };
  refresh();
  text.focus();
}

// ---------- calendar, email, social ----------

const eventRow = (e) => h("div", { class: "event" }, h("span", { class: "muted small" }, e.allDay ? "All day" : showTime(e.start)),
  h("span", {}, e.title, e.where && h("span", { class: "muted small where" }, e.where)));
const problems = (items) => items.filter((x) => x.problem).map((x) => h("div", { class: "notice warn" }, h("p", {}, `${x.name ?? x.address ?? "Social"}: ${x.problem}`)));

/** A setup box: numbered steps, then the boxes to fill in. */
function setupBox(title, lead, steps, fields, label, submit) {
  const go = h("button", { class: "btn primary" }, label);
  return h("form", { class: "notice stack", onsubmit: async (e) => {
    e.preventDefault();
    go.disabled = true;
    go.textContent = "Connecting";
    if (await submit()) for (const f of fields) f.value = "";
    go.disabled = false;
    go.textContent = label;
  } }, h("h2", {}, title), h("p", { class: "muted" }, lead), h("ol", { class: "steps" }, steps.map((s) => h("li", {}, ...[].concat(s)))), h("div", { class: "row wrap" }, fields, go));
}
const secretBox = (placeholder) => h("input", { type: "password", class: "fill", placeholder, "aria-label": placeholder, autocomplete: "off" });
/** Hides a setup box behind a button once there is something to show. */
function setupArea(box, addLabel) {
  const el = h("section");
  let has = null;
  return { el, update: (now) => {
    if (now === has) return;
    has = now;
    el.replaceChildren(now ? btn(addLabel, () => el.replaceChildren(box)) : box);
  } };
}
const accountRow = (kind, id, name, at) => h("div", { class: "task account" }, h("span", { class: "text" }, name, at && h("span", { class: "muted small" }, `  Updated ${showTime(at)}`)),
  confirmBtn("Remove", "Remove it from Homebase?", () => call("removeAccount", kind, id)));

const linkedHead = (title) => h("div", { class: "row between" }, h("h2", {}, title), S.accounts.reading.length ? h("span", { class: "muted small" }, "Checking for updates") : btn("Refresh", () => call("refreshAccounts"), "quiet"));

function viewCalendar() {
  const name = h("input", { type: "text", placeholder: "Name, such as Personal", "aria-label": "Calendar name" });
  const link = secretBox("Paste the secret address");
  const area = setupArea(setupBox("Link your Google Calendar", "Homebase can read this calendar but can't change it.",
    [["Open ", btn("Google Calendar settings", () => call("openWeb", "https://calendar.google.com/calendar/r/settings"), "quiet"), " and choose your calendar on the left."],
      "Under Integrate calendar, copy Secret address in iCal format.", "Paste it here. Treat it like a password, because anyone who has it can see your events."],
    [name, link], "Link calendar", async () => (await tryCall("addCalendar", name.value, link.value)).ok), "Add another calendar");
  const alerts = h("div", { class: "stack" });
  const list = h("section");
  const linked = h("section");
  $view.append(page("Calendar", null, alerts, list, linked, area.el));
  refresh = () => {
    const cals = S.accounts.calendars;
    alerts.replaceChildren(...problems(cals));
    area.update(cals.length > 0);
    const days = Map.groupBy(S.events.filter((e) => e.day >= localDay()), (e) => e.day);
    const name = (d) => d === localDay() ? "Today" : d === localDay(new Date(Date.now() + 864e5)) ? "Tomorrow" : new Date(`${d}T12:00`).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
    list.replaceChildren(...(!cals.length ? [] : days.size ? [...days].map(([d, events]) => h("div", { class: "day" }, h("h2", {}, name(d)), ...events.map(eventRow))) : [h("p", { class: "empty" }, "Nothing on your calendar for the next month.")]));
    linked.replaceChildren(...(cals.length ? [linkedHead("Linked calendars"), ...cals.map((c) => accountRow("calendar", c.id, c.name, c.at))] : []));
  };
  refresh();
}

function viewEmail() {
  const address = h("input", { type: "text", class: "fill", placeholder: "Your email address", "aria-label": "Email address" });
  const pass = secretBox("Paste the app password");
  const area = setupArea(setupBox("Link your inbox", "Works with Gmail, Yahoo Mail and iCloud Mail. Homebase only reads your inbox. It never sends, deletes or marks anything as read.",
    ["Type your email address below.", ["Open the ", btn("app password page", () => call("openPasswordPage", address.value), "quiet"), " and create one named Homebase. Gmail needs 2-Step Verification turned on first."],
      "Paste that app password here, not your normal password. You can cancel it on that page at any time."],
    [address, pass], "Link inbox", async () => (await tryCall("addMail", address.value, pass.value)).ok), "Add another inbox");
  const alerts = h("div", { class: "stack" });
  const reader = h("div");
  const list = h("section");
  const linked = h("section");
  $view.append(page("Email", null, alerts, reader, list, linked, area.el));

  const read = async (m, x) => {
    const body = h("div", { class: "letter" }, "Opening");
    reader.replaceChildren(h("div", { class: "notice stack" }, h("div", { class: "row between" }, h("h2", {}, x.subject), btn("Close", () => reader.replaceChildren(), "quiet")),
      h("p", { class: "muted small" }, `${x.from}${x.address && x.address !== x.from ? `, ${x.address}` : ""}, ${new Date(x.at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}`), body,
      h("div", { class: "row" }, btn(`Open ${m.service}`, () => call("openWeb", m.site)))));
    $view.scrollTop = 0;
    const r = await tryCall("readMail", m.id, x.uid);
    body.textContent = r.ok ? r.value.text : "This email could not be opened.";
    if (r.ok && r.value.files.length) body.append(h("p", { class: "muted small" }, `Attached: ${r.value.files.join(", ")}`));
  };
  let last = "";
  refresh = () => {
    const boxes = S.accounts.mail;
    alerts.replaceChildren(...problems(boxes));
    area.update(boxes.length > 0);
    const key = JSON.stringify(boxes);
    if (key === last) return;
    last = key;
    const all = boxes.flatMap((m) => m.messages.map((x) => ({ m, x }))).sort((a, b) => b.x.at - a.x.at);
    list.replaceChildren(...(!boxes.length ? [] : all.length ? all.map(({ m, x }) => h("button", { type: "button", class: `mail${x.unread ? " unread" : ""}`, onclick: () => read(m, x) },
      h("span", { class: "from" }, x.from), h("span", { class: "subject" }, x.subject), h("span", { class: "muted small" }, localDay(new Date(x.at)) === localDay() ? showTime(x.at) : showDay(localDay(new Date(x.at)))))) : [h("p", { class: "empty" }, "Your inbox is empty.")]));
    linked.replaceChildren(...(boxes.length ? [linkedHead("Linked inboxes"), ...boxes.map((m) => accountRow("mail", m.id, m.address, m.at))] : []));
  };
  refresh();
}

function viewSocial() {
  const key = secretBox("Paste your Windsor.ai key");
  const area = setupArea(setupBox("Link your social accounts", "Uses Windsor.ai, a service that connects to Instagram, YouTube and TikTok. Homebase only reads numbers and posts. It can't post.",
    [["Open ", btn("Windsor.ai", () => call("openWeb", "https://onboard.windsor.ai/"), "quiet"), ", sign in, and link each account you want to see."], "Copy your API key.", "Paste it here."],
    [key], "Link accounts", async () => (await tryCall("linkSocial", key.value)).ok), "Use a different key");
  const alerts = h("div", { class: "stack" });
  const list = h("section");
  const linked = h("section");
  $view.append(page("Social", null, alerts, list, linked, area.el));
  refresh = () => {
    const s = S.accounts.social;
    alerts.replaceChildren(...problems(s ? [s] : []));
    area.update(!!s);
    const n = (v) => (v == null ? "–" : Number(v).toLocaleString());
    list.replaceChildren(...(s?.accounts ?? []).map((a) => h("div", { class: "day" },
      h("div", { class: "figures" }, h("div", {}, h("span", { class: "muted" }, `${a.network}, ${a.handle}`), h("b", {}, n(a.followers)), h("span", { class: "muted small" }, a.network === "YouTube" ? "subscribers" : "followers")),
        h("div", {}, h("span", { class: "muted" }, "Posts"), h("b", {}, n(a.posts))), h("div", { class: "fill" }), a.url && btn("Open profile", () => call("openWeb", a.url))),
      a.recent.length ? h("table", {}, h("thead", {}, h("tr", {}, ["Post", "Views", "Likes", "Comments"].map((t, i) => h("th", { class: i ? "num" : null }, t)))),
        h("tbody", {}, a.recent.map((p) => h("tr", {}, h("td", {}, p.url ? h("button", { type: "button", class: "link", onclick: () => call("openWeb", p.url) }, (p.text || "No caption").slice(0, 90)) : (p.text || "No caption").slice(0, 90), h("div", { class: "muted small" }, showDay(localDay(new Date(p.at))))),
          h("td", { class: "num" }, n(p.views)), h("td", { class: "num" }, n(p.likes)), h("td", { class: "num" }, n(p.comments)))))) : h("p", { class: "muted" }, "No posts in the last 30 days."))));
    linked.replaceChildren(...(s ? [linkedHead("Linked accounts"), accountRow("social", null, "Linked through Windsor.ai", s.at), h("p", { class: "muted small after" }, "Linked another account on Windsor.ai? Refresh to see it here.")] : []));
  };
  refresh();
}

// ---------- videos ----------

function viewVideos(ask) {
  const player = h("div");
  const grid = h("section");
  const links = h("section");
  const folders = h("section");
  const search = h("input", { type: "text", class: "fill", placeholder: "Search videos", "aria-label": "Search videos", oninput: () => draw() });
  let files = null;
  let limit = 60;

  const load = async () => {
    files = (await call("videos")) ?? [];
    if (tab !== "videos") return;
    draw();
    const wanted = files.find((v) => v.id === ask?.play);
    ask = null; // plays once, not again on every refresh
    if (wanted) play(wanted);
  };
  const play = (v) => {
    const el = h("video", { controls: true, autoplay: true, src: `media://video/${v.id}` });
    const trouble = h("p", { class: "muted", hidden: true }, "This video can't play here. Your usual player may be able to open it.");
    el.addEventListener("error", () => { trouble.hidden = false; });
    player.replaceChildren(h("div", { class: "player" }, el, trouble,
      h("div", { class: "row between" }, h("h2", {}, v.name),
        h("div", { class: "row" }, btn("Open in your player", () => call("openVideo", v.id)), btn("Close", () => player.replaceChildren(), "quiet")))));
    $view.scrollTop = 0;
  };
  // Preview frames load only when they scroll into view.
  const seen = new IntersectionObserver((entries) => {
    for (const e of entries)
      if (e.isIntersecting) {
        e.target.src = `media://video/${e.target.dataset.id}#t=2`;
        seen.unobserve(e.target);
      }
  }, { root: $view, rootMargin: "200px" });

  const draw = () => {
    const q = search.value.toLowerCase();
    const hits = files.filter((v) => v.name.toLowerCase().includes(q));
    seen.disconnect();
    if (!hits.length)
      return grid.replaceChildren(h("p", { class: "empty" }, files.length ? "No video has that in its name." : "No videos found yet. Add the folder where you keep them."));
    grid.replaceChildren(h("div", { class: "videos" }, hits.slice(0, limit).map((v) => {
      const frame = h("video", { preload: "metadata", muted: true, tabIndex: -1 });
      frame.dataset.id = v.id;
      seen.observe(frame);
      return h("button", { class: "video", type: "button", title: v.name, onclick: () => play(v) },
        h("div", { class: "frame" }, frame), h("span", { class: "name" }, v.name), h("span", { class: "muted small" }, new Date(v.modified).toLocaleDateString()));
    })), hits.length > limit ? btn("Show more", () => { limit += 60; draw(); }) : "");
  };

  const title = h("input", { type: "text", placeholder: "Name", "aria-label": "Link name" });
  const url = h("input", { type: "text", class: "fill", placeholder: "https:// link to a video", "aria-label": "Video link" });
  const linkForm = h("form", { class: "row", onsubmit: async (e) => {
    e.preventDefault();
    if ((await tryCall("addLink", title.value, url.value)).ok) title.value = url.value = "";
  } }, title, url, h("button", { class: "btn" }, "Save link"));
  const linkList = h("div", { class: "list" });
  links.append(h("h2", {}, "Video links"), linkForm, linkList);

  $view.append(page("Videos", null, player,
    h("div", { class: "row" }, search, btn("Refresh", load)), grid, links, folders));
  grid.append(h("p", { class: "empty" }, "Looking for videos"));

  let folderKey = JSON.stringify(S.videoFolders);
  refresh = () => {
    linkList.replaceChildren(...S.links.map((l) => h("div", { class: "task" }, h("span", { class: "text" }, l.title), btn("Delete", () => call("removeLink", l.id), "quiet"), btn("Watch", () => call("openLink", l.id)))));
    folders.replaceChildren(h("h2", {}, "Folders"), h("div", { class: "list" }, S.videoFolders.map((f) =>
      h("div", { class: "task" }, h("span", { class: "text muted" }, f), btn("Remove", () => call("removeVideoFolder", f), "quiet")))),
      h("div", { class: "row after" }, btn("Add folder", () => call("addVideoFolder"))));
    const key = JSON.stringify(S.videoFolders);
    if (key !== folderKey) {
      folderKey = key;
      load();
    }
  };
  refresh();
  load();
}

// ---------- pc stats ----------

let PC = null;
const size = (n) => {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (n >= 1000 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n.toLocaleString(undefined, { maximumFractionDigits: n < 10 && i > 1 ? 1 : 0 })} ${units[i]}`;
};
function dial(percent) {
  const round = 2 * Math.PI * 43;
  const label = svg("text", { x: 50, y: 58 });
  label.textContent = percent == null ? "–" : `${percent}%`;
  return svg("svg", { class: "dial", viewBox: "0 0 100 100", "aria-hidden": "true" }, svg("circle", { cx: 50, cy: 50, r: 43 }),
    ...(percent ? [svg("circle", { class: `value${percent >= 90 ? " high" : ""}`, cx: 50, cy: 50, r: 43, "stroke-dasharray": `${(round * percent) / 100} ${round}` })] : []), label);
}
/** The last two minutes, newest at the right. */
function trace(series, max) {
  const el = svg("svg", { class: "trace", viewBox: "0 0 59 100", preserveAspectRatio: "none", "aria-hidden": "true" });
  series.forEach((points, i) => {
    if (points.length < 2) return;
    const from = 60 - points.length;
    const line = points.map((v, k) => `${k ? "L" : "M"}${from + k} ${98 - (96 * Math.min(v, max)) / max}`).join("");
    if (!i) el.append(svg("path", { class: "area", d: `${line}L59 100L${from} 100Z` }));
    el.append(svg("path", { class: `line${i ? " second" : ""}`, d: line }));
  });
  return el;
}

function viewPc() {
  const body = h("div");
  $view.append(page("PC stats", "The last two minutes on this computer.", body));
  const card = (name, detail, percent, chart, extra) => h("div", { class: "gauge", role: "group", "aria-label": `${name}: ${percent == null ? "no reading" : `${percent}%`}` },
    h("div", { class: "top" }, extra ?? dial(percent), h("div", {}, h("h2", {}, name), h("p", { class: "muted small", title: detail }, detail))), chart);
  refresh = () => {
    if (!PC) return body.replaceChildren(h("p", { class: "empty" }, "Taking the first reading"));
    const { history: H, ram, disk } = PC;
    const missing = PC.waiting ? "Reading" : "Not available on this computer";
    const speed = (n) => (n == null ? "–" : `${size(n)}/s`);
    const net = Math.max(50e3, ...H.down, ...H.up);
    const hours = Math.floor(PC.uptime / 3600);
    body.replaceChildren(h("div", { class: "gauges" },
      card("Processor", `${PC.cpuName}, ${PC.threads} threads`, PC.cpu, trace([H.cpu], 100)),
      card("Memory", `${size(ram.used)} of ${size(ram.total)}`, Math.round((100 * ram.used) / ram.total), trace([H.ram], 100)),
      card("Graphics", PC.gpu == null ? missing : (PC.gpuName ?? "Graphics card"), PC.gpu, trace([H.gpu], 100)),
      h("div", { class: "gauge", role: "group", "aria-label": "Network" }, h("h2", {}, "Network"),
        h("div", { class: "facts" }, h("div", {}, h("span", { class: "muted small" }, "Download"), h("b", {}, speed(PC.down))), h("div", {}, h("span", { class: "muted small" }, "Upload (gold line)"), h("b", {}, speed(PC.up)))),
        trace([H.down, H.up], net))),
      h("div", { class: "facts after" },
        h("div", {}, h("span", { class: "muted small" }, "Free disk space"), h("b", {}, disk ? `${size(disk.free)} of ${size(disk.total)}` : "–")),
        h("div", {}, h("span", { class: "muted small" }, "On for"), h("b", {}, hours >= 48 ? `${Math.floor(hours / 24)} days` : hours ? `${hours} ${hours === 1 ? "hour" : "hours"}` : `${Math.floor(PC.uptime / 60)} minutes`))));
  };
  refresh();
}

// ---------- helpers ----------

function jobCard(j) {
  const active = j.status === "running" || j.status === "queued";
  const card = h("details", { class: "job", open: openJobs.has(j.id), ontoggle: (e) => (e.target.open ? openJobs.add(j.id) : openJobs.delete(j.id)) },
    h("summary", {}, h("span", { class: `dot ${j.status}` }), h("span", { class: "title" }, j.title),
      h("span", { class: "muted small" }, active || j.status !== "done" ? STATUS[j.status] : `${new Date(j.finishedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}, ${showTime(j.finishedAt)}`)));
  const body = h("div", { class: "body" });
  if (j.report && !active) body.append(md(j.report));
  if (j.status === "running") body.append(h("div", { class: "live", id: `live-${j.id}` }, live[j.id] ?? ""));
  const log = h("ul", { class: "log" }, j.log.slice(-40).map((l) => h("li", {}, h("time", {}, showTime(l.at)), h("span", {}, l.text))));
  body.append(j.status === "done" && j.log.length > 3 ? h("details", {}, h("summary", { class: "muted small" }, "What it did"), log) : log);
  body.append(h("div", { class: "row wrap" },
    active && btn("Stop", () => call("stopJob", j.id)),
    ["paused", "stopped", "failed"].includes(j.status) && btn("Continue", () => call("resumeJob", j.id), "primary"),
    j.files.length > 0 && btn(j.files.length === 1 ? `Open ${j.files[0]} folder` : `Open ${j.files.length} files`, () => call("openJobFolder", j.id)),
    j.status !== "running" && confirmBtn("Remove", "Remove this job?", () => call("removeJob", j.id)),
    j.cost > 0 && h("span", { class: "muted small", title: "Estimated from Claude's list prices" }, `About $${j.cost.toFixed(2)}`)));
  card.append(body);
  return card;
}

function jobsSection(agent, placeholder, empty) {
  const list = h("div");
  const ask = composer(placeholder, async (text) => (await tryCall("askAgent", agent, text)).ok, "Start");
  const el = h("section", {}, ask, list);
  let last = "";
  const update = () => {
    const jobs = jobsOf(agent);
    const key = JSON.stringify(jobs);
    if (key === last) return;
    last = key;
    list.replaceChildren(...(jobs.length ? jobs.map(jobCard) : [h("p", { class: "empty" }, empty)]));
  };
  return { el, update };
}

function daily(agent, label) {
  return h("label", { class: "switch muted" },
    h("input", { type: "checkbox", checked: !!S.settings.daily[agent], disabled: !S.hasKey, onchange: (e) => call("setDaily", agent, e.target.checked) }), label);
}

function viewResearch() {
  const notice = h("div");
  const jobs = jobsSection("research", "What came up today that you want looked into?", "Type anything you heard, saw or wondered about today. Research looks into it in the background and reports to the main agent.");
  $view.append(page("Research", "Looks into things that come up during your day.", notice, jobs.el));
  refresh = () => {
    notice.replaceChildren(...(S.hasKey ? [] : [needsKey()]));
    jobs.update();
  };
  refresh();
}

function viewIdeas() {
  const notice = h("div");
  const jobs = jobsSection("ideas", "Ask about one part of the app, or press Get ideas", "No ideas yet. Press Get ideas and the helper looks at how you use Homebase, then suggests what to add or change.");
  const p = page("App ideas", "Suggests ways to improve Homebase. It never changes anything itself.",
    notice, h("div", { class: "row between wrap" }, btn("Get ideas", () => call("runNow", "ideas"), "primary"), daily("ideas", "Do this once a day")), jobs.el);
  $view.append(p);
  refresh = () => {
    notice.replaceChildren(...(S.hasKey ? [] : [needsKey()]));
    jobs.update();
  };
  refresh();
}

// ---------- money ----------

function viewMoney() {
  let month = null;
  let m = null;
  const setup = h("section");
  const numbers = h("section");
  const jobs = jobsSection("money", "Ask about your spending or budget", "Ask a question, or press Check my spending.");
  const helper = h("section");
  const tx = h("section");
  const sources = h("section");
  $view.append(page("Money", "Your spending and budget, kept on this computer.", setup, numbers, helper, tx, sources));

  const load = async () => {
    m = await call("money", month);
    if (m && tab === "money") draw();
  };
  const importFiles = async () => {
    const r = await call("importStatements");
    if (!r?.length) return;
    toast(r.map((x) => (x.error ? `${x.source}: ${x.error}` : `${x.source}: ${x.added} added${x.already ? `, ${x.already} already here` : ""}${x.skipped ? `, ${x.skipped} rows could not be read` : ""}`)).join(" "));
    load();
  };
  const linkForm = () => {
    const code = h("input", { type: "password", class: "fill", placeholder: "Paste the setup code", "aria-label": "Setup code" });
    const add = btn("Link bank", async () => {
      add.disabled = true;
      const r = await tryCall("linkBank", code.value);
      add.disabled = false;
      if (r.ok) toast(`Bank linked. ${r.value} transactions added.`);
      load();
    }, "primary");
    return h("div", { class: "notice stack" },
      h("h2", {}, "Link your bank"),
      h("p", { class: "muted" }, "This uses SimpleFIN, a separate service that costs $1.50 a month or $15 a year plus tax. You sign in to your bank on their site, never here. Homebase can read transactions but cannot move money."),
      h("div", { class: "row wrap" }, btn("Open SimpleFIN", () => call("openBankSite")), code, add),
      h("div", { class: "row wrap muted small" }, "Free instead: download a CSV statement from your bank.", btn("Add statement file", importFiles)));
  };

  const draw = () => {
    const has = m.months.length > 0;
    if (!S.bankLinked && !has) setup.replaceChildren(linkForm());
    else setup.replaceChildren(...(m.bankProblem ? [h("div", { class: "notice warn" }, h("p", {}, m.bankProblem))] : []));

    if (!has) numbers.replaceChildren();
    else {
      const pick = h("select", { "aria-label": "Month", onchange: (e) => { month = e.target.value; load(); } },
        m.months.map((x) => h("option", { value: x, selected: x === m.month }, new Date(`${x}-15`).toLocaleDateString(undefined, { month: "long", year: "numeric" }))));
      const cats = [...m.categories, ...m.allCategories.filter((c) => !["Income", "Transfers"].includes(c) && !m.categories.some((x) => x.name === c)).map((name) => ({ name, spent: 0, budget: null }))];
      const row = (c) => {
        const share = c.budget ? Math.max(0, Math.min(1, c.spent / c.budget)) : 0;
        const bar = c.budget && svg("svg", { class: "meter", viewBox: "0 0 100 6", preserveAspectRatio: "none", "aria-hidden": "true" },
          svg("rect", { width: 100, height: 6 }), svg("rect", { class: `value${c.spent > c.budget ? " over" : ""}`, width: share * 100, height: 6 }));
        return h("tr", {}, h("td", {}, c.name), h("td", { width: "36%" }, bar), h("td", { class: "num" }, money(c.spent)),
          h("td", { class: "num" }, h("input", { type: "number", min: 0, step: 1, value: c.budget ?? "", placeholder: "None", "aria-label": `Monthly budget for ${c.name}`,
            onchange: async (e) => { await call("setBudget", c.name, e.target.value); load(); } })));
      };
      const used = cats.filter((c) => c.spent || c.budget);
      const rest = cats.filter((c) => !c.spent && !c.budget);
      const head = () => h("thead", {}, h("tr", {}, h("th", {}, "Category"), h("th", {}), h("th", { class: "num" }, "Spent"), h("th", { class: "num" }, "Monthly budget")));
      numbers.replaceChildren(
        h("div", { class: "figures" },
          h("div", {}, h("span", { class: "muted" }, "Spent"), h("b", {}, money(m.spent))),
          h("div", {}, h("span", { class: "muted" }, "Came in"), h("b", {}, money(m.income))),
          m.accounts.map((a) => h("div", {}, h("span", { class: "muted" }, a.name), h("b", {}, money(a.balance)))),
          h("div", { class: "fill" }), pick),
        h("table", { class: "budget" }, head(), h("tbody", {}, used.map(row))),
        rest.length ? h("details", {}, h("summary", { class: "muted small" }, "Set a budget for another category"), h("table", { class: "budget" }, h("tbody", {}, rest.map(row)))) : "");
    }

    const allow = h("div", { class: "notice row between wrap" },
      h("p", { class: "fill" }, `To answer questions, the Money helper sends your transactions to ${thinker()}. It has no web access and cannot move money. Your bank login is never included.`),
      btn("Allow", () => call("allowMoney", true), "primary"));
    helper.replaceChildren(h("h2", {}, "Money helper"), ...(!S.hasKey ? [needsKey()] : !S.settings.moneyConsent ? [allow] : [
      h("div", { class: "row between wrap" }, btn("Check my spending", () => call("runNow", "money"), "primary", { disabled: !has }), daily("money", "Do this once a day")), jobs.el]));

    tx.replaceChildren(...(has ? [h("details", {}, h("summary", {}, `Transactions this month (${m.transactions.length})`),
      h("table", { class: "tx" }, h("tbody", {}, m.transactions.map((t) => h("tr", {}, h("td", { class: "muted" }, showDay(t.date)), h("td", {}, t.desc),
        h("td", {}, h("select", { "aria-label": `Category for ${t.desc}`, onchange: async (e) => {
          const n = await call("setCategory", t.desc, e.target.value);
          if (n > 1) toast(`${n} matching transactions moved to ${e.target.value}.`);
          load();
        } }, m.allCategories.map((c) => h("option", { selected: c === t.category }, c)))),
        h("td", { class: "num" }, money(t.amount)))))))] : []));

    sources.replaceChildren(...(has || S.bankLinked ? [h("h2", {}, "Where this comes from"),
      S.bankLinked && h("div", { class: "task" }, h("span", { class: "text" }, `Linked bank${m.bankAt ? `, updated ${new Date(m.bankAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` : ""}`),
        confirmBtn("Unlink", "Unlink the bank?", async () => { await call("unlinkBank"); load(); }), btn("Update now", async () => { await call("syncBank"); load(); })),
      ...m.sources.filter((s) => !s.startsWith("Bank: ")).map((s) => h("div", { class: "task" }, h("span", { class: "text" }, s),
        btn("Swap in and out", async () => { await call("flipStatement", s); load(); }, "quiet", { title: "Use this if purchases show up as money coming in" }),
        confirmBtn("Remove", "Remove this file's transactions?", async () => { await call("removeStatement", s); load(); }))),
      h("div", { class: "row after" }, btn("Add statement file", importFiles)),
      !S.bankLinked && linkForm()].filter(Boolean) : []));
  };

  let key = "";
  refresh = () => {
    jobs.update();
    const k = JSON.stringify([S.bankLinked, S.hasKey, S.settings.moneyConsent, S.jobs.filter((j) => j.agent === "money").map((j) => j.status)]);
    if (k !== key) {
      key = k;
      load();
    }
  };
  refresh();
}

const VIEWS = { home: viewHome, claude: viewClaude, tasks: viewTasks, calendar: viewCalendar, food: viewFood, email: viewEmail, social: viewSocial, videos: viewVideos, spanish: viewSpanish, research: viewResearch, ideas: viewIdeas, money: viewMoney, pc: viewPc, build: viewChange, settings: viewSettings };

// ---------- start ----------

const extra = new CSSStyleSheet(); // styling the person asked for, on top of the app's own
document.adoptedStyleSheets = [extra];
let styled = "";
let dressed = "";
function dress() {
  document.documentElement.dataset.theme = S.hud.theme;
  document.documentElement.style.setProperty("--solid", `${100 - S.hud.glass}%`);
  const tokyo = S.hud.scene === "tokyo" && rainWorks;
  document.body.classList.toggle("tokyo", tokyo);
  $rain.hidden = !tokyo;
  wear(S.design.vars);
  document.documentElement.style.setProperty("--zoom", S.design.textSize / 100);
  if (styled !== S.design.css) extra.replaceSync((styled = S.design.css));
  const look = JSON.stringify([S.hud.theme, S.design]);
  if (dressed !== look) {
    dressed = look;
    placeCore();
    core.dress();
    hologram?.dress();
  }
}
const $rain = document.getElementById("rain");
let rainWorks = false; // until it is ready to draw
const panes = () => [{ x: 0, y: 0, w: innerWidth, h: innerHeight, r: 2 }];
/** The thin line around the sheet, with its two cut corners. */
function outline() {
  const [w, d, cut] = [innerWidth, innerHeight, 30];
  document.querySelector("#frame path").setAttribute("d",
    `M14.5 14.5H${w - 14.5 - cut}L${w - 14.5} ${14.5 + cut}V${d - 14.5}H${14.5 + cut}L14.5 ${d - 14.5 - cut}Z`);
}
addEventListener("resize", () => {
  outline();
  placeCore();
});
const rainReady = (ok) => {
  rainWorks = ok;
  if (S) dress();
  Rain.draw();
};
Rain.start($rain, panes, window.SCENE).then(rainReady);
$rain.addEventListener("rainlost", () => rainReady(false));
/** The sheet floats in from further away each time the panel opens. */
const arrive = () => {
  hologram?.appear();
  document.body.classList.remove("arrive");
  if (document.hidden) return;
  void document.body.offsetWidth; // restarts the animation
  document.body.classList.add("arrive");
};
document.addEventListener("visibilitychange", arrive);
for (const el of document.querySelectorAll(".edge")) {
  el.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    el.setPointerCapture(e.pointerId);
    call("stretch", el.dataset.edge);
  });
  el.addEventListener("lostpointercapture", () => call("stretch", null));
}

api.onState((s) => {
  const only = S && withoutSpeech(S) === withoutSpeech(s);
  S = s;
  drawSpeech();
  if (only) return;
  dress();
  if (!tabName(tab)) return go("home"); // its page was just removed
  for (const j of S.jobs) if (j.status !== "running") delete live[j.id];
  drawNav();
  refresh();
});
api.onDelta(({ target, text }) => {
  live[target] = ((live[target] ?? "") + text).replace(/<\/?es>/g, "");
  const chat = document.querySelector(".chat");
  const atEnd = chat && chat.scrollHeight - chat.scrollTop - chat.clientHeight < 80;
  drawLive(target);
  if (target === "main" && atEnd) chat.scrollTop = chat.scrollHeight;
});
api.onStats((p) => {
  PC = p;
  if (tab === "pc") refresh();
});
api.onLevel((n) => {
  core.level(n);
  hologram?.level(n);
});
api.onOpen((id, detail) => {
  if (detail?.stop) return document.querySelectorAll(".player video").forEach((v) => v.pause());
  if (id !== tab || detail) go(id, detail);
});
setInterval(() => {
  if (!S) return;
  if (tab === "home") refresh();
  core.draw();
}, 20e3);
(async () => {
  S = await call("state");
  dress();
  outline();
  drawSpeech();
  arrive();
  go(tabName(S.design.startTab) ? S.design.startTab : "home");
})();
