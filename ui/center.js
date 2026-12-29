"use strict";
// The business dashboard on Home: figures, what needs an answer, the day's jobs and the charts. Loaded before app.js, whose helpers it uses.

const plural = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
function ago(ms) {
  const day = localDay(new Date(ms));
  if (day === localDay()) return `today at ${showTime(ms)}`;
  if (day === localDay(new Date(Date.now() - 864e5))) return `yesterday at ${showTime(ms)}`;
  return `on ${showDay(day)} at ${showTime(ms)}`;
}
const dayName = (day, long = false) => day === localDay() ? "today" : day === localDay(new Date(new Date().setHours(36))) ? "tomorrow" : new Date(`${day}T12:00`).toLocaleDateString(undefined, long ? { weekday: "long", month: "short", day: "numeric" } : { weekday: "long" });

// ---------- charts ----------

const $tip = document.getElementById("tip");
/** Shows a reading next to the mark under the mouse or the keyboard. */
function tip(el, words) {
  const show = () => {
    const b = el.getBoundingClientRect();
    $tip.textContent = words();
    $tip.hidden = false;
    const t = $tip.getBoundingClientRect();
    $tip.style.left = `${Math.max(20, Math.min(innerWidth - t.width - 20, b.x + b.width / 2 - t.width / 2))}px`;
    $tip.style.top = `${Math.max(20, b.y - t.height - 8)}px`;
  };
  const hide = () => { $tip.hidden = true; };
  for (const [on, off] of [["pointerenter", "pointerleave"], ["focus", "blur"]]) {
    el.addEventListener(on, show);
    el.addEventListener(off, hide);
  }
  return el;
}

/** Thin columns from one baseline. The marked column stands out and carries its number; the rest say theirs on hover. */
function columns(rows, { mark = rows.length - 1, every = 1 } = {}) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return h("div", { class: "columns", role: "group" }, rows.map((r, i) => {
    const bar = h("i");
    bar.style.height = `${(100 * r.n) / max}%`;
    return tip(h("div", { class: `column${i === mark ? " now" : ""}`, tabIndex: 0, role: "img", "aria-label": r.tip },
      h("span", { class: "plot" }, h("b", {}, i === mark ? r.n.toLocaleString() : ""), bar), h("span", { class: "tick" }, (rows.length - 1 - i) % every ? "" : r.label)), () => r.tip);
  }));
}

/** One line over days, with a reading for the day under the mouse. */
function dayLine(rows, words) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  const x = (i) => (100 * i) / Math.max(1, rows.length - 1);
  const y = (n) => 97 - (92 * n) / max;
  const d = rows.map((r, i) => `${i ? "L" : "M"}${x(i).toFixed(2)} ${y(r.n).toFixed(2)}`).join("");
  const dot = h("i", { class: "dot-at", hidden: true });
  const plot = h("div", { class: "day-line", tabIndex: 0, role: "img", "aria-label": `${rows.map(words).join(". ")}` },
    svg("svg", { viewBox: "0 0 100 100", preserveAspectRatio: "none", "aria-hidden": "true" }, svg("path", { class: "area", d: `${d}L100 100L0 100Z` }), svg("path", { class: "line", d })), dot);
  const read = (i) => {
    dot.hidden = false;
    dot.style.left = `${x(i)}%`;
    dot.style.top = `${y(rows[i].n)}%`;
    const at = dot.getBoundingClientRect();
    $tip.textContent = words(rows[i]);
    $tip.hidden = false;
    const t = $tip.getBoundingClientRect();
    $tip.style.left = `${Math.max(20, Math.min(innerWidth - t.width - 20, at.x + at.width / 2 - t.width / 2))}px`;
    $tip.style.top = `${at.y - t.height - 8}px`;
  };
  let on = rows.length - 1;
  const off = () => { dot.hidden = $tip.hidden = true; };
  plot.addEventListener("pointermove", (e) => {
    const b = plot.getBoundingClientRect();
    read((on = Math.max(0, Math.min(rows.length - 1, Math.round(((e.clientX - b.x) / b.width) * (rows.length - 1))))));
  });
  plot.addEventListener("pointerleave", off);
  plot.addEventListener("focus", () => read(on));
  plot.addEventListener("blur", off);
  plot.addEventListener("keydown", (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    read((on = Math.max(0, Math.min(rows.length - 1, on + step))));
  });
  return h("div", {}, plot, h("div", { class: "row between tick" }, h("span", {}, showDay(rows[0].day)), h("span", {}, `Highest: ${max === 1 && !rows.some((r) => r.n) ? 0 : max.toLocaleString()}`), h("span", {}, showDay(rows.at(-1).day))));
}

// ---------- readings ----------

const PAID = { full: "Prepaid", part: "Part paid", none: "No deposit", warranty: "Warranty" };
const monday = (ms) => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
};
/** Jobs from the report, or the linked calendar's events before the first one. */
const allJobs = () => S.center.report?.jobs ?? S.events.filter((e) => !e.allDay).map((e) => ({ id: e.id ?? e.title, title: e.title, start: e.start, end: e.end, paid: null, url: null }));

function weeks(jobs, n) {
  const now = monday(Date.now());
  return Array.from({ length: n }, (_, i) => {
    const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7 * (n - 1 - i));
    const to = new Date(from.getFullYear(), from.getMonth(), from.getDate() + 7);
    const count = jobs.filter((j) => j.start >= +from && j.start < +to).length;
    const name = showDay(localDay(from));
    return { n: count, label: name, tip: `Week of ${name}: ${plural(count, "job")}` };
  });
}
const change = (now, was, name) => (!was ? "" : now === was ? `Same as ${name}` : `${Math.round((100 * Math.abs(now - was)) / was)}% ${now > was ? "more" : "fewer"} than ${name}`);
const monthName = (m, month = "long") => new Date(`${m}-15T12:00`).toLocaleDateString(undefined, { month });

// ---------- the dashboard ----------

function dashboard() {
  const figures = h("section", { class: "kpis" });
  const asks = h("div", { class: "list" });
  const asksHead = h("h2");
  const add = h("input", { type: "text", class: "fill", placeholder: "Add a task for today", "aria-label": "Add a task for today",
    onkeydown: async (e) => {
      if (e.key === "Enter" && add.value.trim() && (await tryCall("addForToday", add.value)).ok) add.value = "";
    } });
  const day = h("section");
  const charts = h("section", { class: "charts" });
  const lists = h("section", { class: "charts" });
  const foot = h("section", { class: "sources" });
  const el = h("div", { class: "dash-body" }, figures, h("div", { class: "pair" }, h("section", {}, asksHead, asks, h("div", { class: "row after" }, add)), day), charts, lists, foot);

  const figure = (label, value, note, to, warn = false) => h("button", { type: "button", class: `kpi${warn ? " warn" : ""}`, onclick: () => (to === "home" ? charts.scrollIntoView({ block: "start" }) : go(to)) },
    h("span", { class: "muted small" }, label), h("b", {}, value), h("span", { class: "muted small note" }, note));

  const drawFigures = (R, jobs, shown) => {
    const list = shown ? jobs.filter((j) => localDay(new Date(j.start)) === shown) : [];
    const paid = (k) => list.filter((j) => j.paid === k).length;
    const [last, now] = weeks(jobs, 2);
    const g = R?.google.at(-1);
    const before = R?.google.at(-2);
    const unread = S.accounts.mail.length ? S.accounts.mail.reduce((n, m) => n + m.messages.filter((x) => x.unread).length, 0) : R?.email?.unread;
    const social = R?.social.length ? R.social : (S.accounts.social?.accounts ?? []);
    const open = S.tasks.filter((t) => !t.done);
    const late = open.filter((t) => t.due && t.due < localDay()).length;
    const known = R || S.accounts.calendars.length;
    figures.replaceChildren(...[
      figure(shown && shown !== localDay() ? `Jobs ${dayName(shown)}` : "Jobs today", known ? list.length : "–", !known ? "No calendar yet" : !list.length ? "Nothing booked" : paid("none") ? `${paid("none")} without a deposit` : R ? "All with a deposit" : "", "calendar"),
      figure("Jobs this week", known ? now.n : "–", known ? `${last.n} last week` : "No calendar yet", "calendar"),
      figure("Google calls", g?.calls ?? "–", !g ? "No report yet" : `${monthName(g.month)}${before ? `. ${change(g.calls, before.calls, monthName(before.month))}` : ""}`, "home", !!before && g.calls < before.calls * 0.8),
      figure("Unread email", unread ?? "–", unread == null ? "Not linked yet" : S.accounts.mail.length ? "In your inbox" : R.email.span, "email"),
      figure("Followers", social.length ? social.reduce((n, a) => n + (a.followers ?? 0), 0).toLocaleString() : "–", social.length ? [...new Set(social.map((a) => a.network))].join(", ") : "Not linked yet", "social"),
      figure("Open tasks", open.length, late ? `${late} late` : "None late", "tasks", late > 0),
      S.moneyNow ? figure(`Spent, ${monthName(S.moneyNow.month)}`, Math.round(S.moneyNow.spent).toLocaleString(), `${Math.round(S.moneyNow.income).toLocaleString()} came in`, "money") : null,
    ].filter(Boolean));
  };

  let last = null; // the newest answer, so a wrong press can be taken back
  const askRow = (a) => {
    const say = async (said, words) => {
      last = { id: a.id, ask: a.ask, said, words };
      if (!(await tryCall("answerAsk", a.id, said)).ok) last = null;
    };
    const soon = a.by && a.by - Date.now() < 18 * 36e5;
    return h("div", { class: "ask" },
      h("div", { class: "fill" }, h("p", {}, a.ask), h("p", { class: `muted small${soon ? " soon" : ""}` }, [a.by && `By ${showTime(a.by)} ${dayName(localDay(new Date(a.by)))}`, a.why].filter(Boolean).join(". "))),
      h("div", { class: "row answers" }, a.url && btn("Open", () => call("openWeb", a.url), "quiet"), btn("Not yet", () => say("task", "Added to today's tasks"), "", { title: "Puts it on today's task list" }), btn("Done", () => say("done", "Marked done"), "primary")));
  };
  const undoRow = () => h("div", { class: "row between undo small muted", role: "status" }, h("span", {}, `${last.words}: ${last.ask}`),
    btn("Undo", async () => { if ((await tryCall("unanswerAsk", last.id)).ok) last = null; }, "quiet"));
  let allAsks = false;
  const drawAsks = () => {
    const open = S.tasks.filter((t) => !t.done).sort(byDue);
    const due = open.filter((t) => t.due && t.due <= localDay());
    const waiting = S.center.asks;
    asksHead.textContent = waiting.length ? `Is this done? ${waiting.length} to answer` : "Today's tasks";
    const rest = open.length - Math.min(due.length, 6);
    const some = allAsks ? waiting : waiting.slice(0, 4);
    asks.replaceChildren(...(last && !waiting.some((a) => a.id === last.id) ? [undoRow()] : []), ...some.map(askRow), ...(waiting.length > some.length ? [btn(`${waiting.length - some.length} more to answer`, () => { allAsks = true; drawAsks(); }, "quiet more")] : []),
      ...(waiting.length && due.length ? [h("h3", { class: "after" }, "Today's tasks")] : []), ...due.slice(0, 6).map(taskRow),
      ...(!waiting.length && !due.length ? [h("p", { class: "muted" }, S.tasks.some((t) => t.done && t.due === localDay()) ? "Everything for today is done." : "Nothing is waiting for you.")] : []),
      ...(rest > 0 ? [btn(due.length > 6 ? `${rest} more tasks` : `${plural(rest, "task")} for later or without a date`, () => go("tasks"), "quiet more")] : []));
  };

  const drawDay = (jobs, shown) => {
    if (!shown) return day.replaceChildren(h("h2", {}, "Jobs"), h("p", { class: "muted" }, S.center.report || S.accounts.calendars.length ? "Nothing booked from here on." : "Your booked jobs show up here with the first report."));
    const list = jobs.filter((j) => localDay(new Date(j.start)) === shown);
    const hour = (ms) => { const d = new Date(ms); return localDay(d) === shown ? d.getHours() + d.getMinutes() / 60 : 24; };
    const from = Math.floor(Math.min(9, ...list.map((j) => hour(j.start))));
    const to = Math.ceil(Math.max(18, ...list.map((j) => hour(j.end))));
    const at = (n) => `${(100 * (n - from)) / (to - from)}%`;
    const now = hour(Date.now());
    const clockName = (n) => new Date(2000, 0, 1, n).toLocaleTimeString(undefined, { hour: "numeric" });
    const line = () => {
      if (shown !== localDay() || now < from || now > to) return null;
      const l = h("i", { class: "now-line" });
      l.style.left = at(now);
      return l;
    };
    const step = to - from > 10 ? 3 : 2;
    const scale = h("div", { class: "scale tick", "aria-hidden": "true" }, Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => {
      const t = h("span", { class: i === 0 ? "first" : from + i * step === to ? "last" : null }, clockName(from + i * step));
      t.style.left = at(from + i * step);
      return t;
    }));
    const title = dayName(shown, true);
    day.replaceChildren(h("h2", {}, `Jobs ${/^to/.test(title) ? title : `on ${title}`}`), h("div", { class: "jobs" }, list.map((j) => {
      const bar = h("i", { class: `job-bar ${j.paid ?? ""}` });
      bar.style.left = at(hour(j.start));
      bar.style.width = `calc(${(100 * (hour(j.end) - hour(j.start))) / (to - from)}% - 2px)`;
      const words = `${showTime(j.start)} to ${showTime(j.end)}`;
      return h(j.url ? "button" : "div", { class: "job-row", ...(j.url && { type: "button", title: "Open in your calendar", onclick: () => call("openWeb", j.url) }) },
        h("span", { class: "row between" }, h("span", { class: "job-title" }, j.title), h("span", { class: `paid ${j.paid ?? ""}` }, PAID[j.paid] ?? "")),
        h("span", { class: "muted small" }, words), h("span", { class: "track" }, bar, line()));
    }), scale));
  };

  const block = (title, note, body, to) => h("div", { class: "chart" }, h("div", { class: "row between" }, h("h2", {}, title), to), note && h("p", { class: "muted small" }, note), body);
  const drawCharts = (R, jobs) => {
    const out = [];
    if (jobs.length) {
      const w = weeks(jobs, 9).slice(R ? 0 : -1);
      if (w.length > 1) out.push(block("Jobs each week", "From your calendar. The last bar is this week.", columns(w, { every: 2 })));
    }
    if (R?.google.length) {
      const list = R.google.slice(-6);
      const one = (k, name) => h("div", {}, h("p", { class: "small" }, name), columns(list.map((m) => ({ n: m[k] ?? 0, label: monthName(m.month, "short"), tip: `${monthName(m.month)}: ${(m[k] ?? 0).toLocaleString()} ${name.toLowerCase()}` })), { every: Math.max(1, list.length - 1) }));
      out.push(block("Customers from Google", `Through ${monthName(list.at(-1).month)}, from Google's monthly report.`, h("div", { class: "trio" }, one("calls", "Calls"), one("directions", "Directions"), one("website", "Website visits"))));
    }
    const days = new Map();
    for (const s of R?.social ?? []) for (const d of s.days) days.set(d.day, (days.get(d.day) ?? 0) + d.views);
    const line = [...days].map(([d, n]) => ({ day: d, n })).sort((a, b) => a.day.localeCompare(b.day));
    if (line.length > 1) {
      const names = R.social.filter((s) => s.days.length);
      out.push(block("Social views each day", `${names.map((s) => s.handle).join(" and ")}. ${plural(line.reduce((n, r) => n + r.n, 0), "view")} in ${line.length} days.`, dayLine(line, (r) => `${showDay(r.day)}: ${plural(r.n, "view")}`), btn("Social", () => go("social"), "quiet")));
    }
    charts.replaceChildren(...out);
    charts.hidden = !out.length;
  };

  const drawLists = (R) => {
    const out = [];
    const open = (url, words) => (url ? h("button", { type: "button", class: "link", onclick: () => call("openWeb", url) }, words) : words);
    if (R?.email?.items.length) out.push(block("Email worth a look", R.email.address, h("div", { class: "list" }, R.email.items.slice(0, 5).map((m) => h("div", { class: "line" }, h("p", {}, open(m.url, m.subject)), h("p", { class: "muted small" }, [m.from, m.at && showDay(localDay(new Date(m.at))), m.note].filter(Boolean).join(". ")))))));
    if (R?.reviews.length) out.push(block("Newest Google reviews", null, h("div", { class: "list" }, R.reviews.slice(0, 5).map((v) => h("div", { class: "line" },
      h("p", { class: "row between" }, h("span", {}, v.name), h("span", { class: "stars", role: "img", "aria-label": `${v.stars} of 5 stars` }, "★".repeat(v.stars), h("i", {}, "★".repeat(5 - v.stars)))), h("p", { class: "muted small" }, [v.at && showDay(localDay(new Date(v.at))), v.text || "Rating only"].filter(Boolean).join(". ")))))));
    const w = S.spanish.words.find((x) => !x.known);
    const food = foodLine();
    if (w || food) out.push(block("You", null, h("div", { class: "list" }, food, w && h("div", { class: "row line" }, hearButton(w.es),
      h("div", { class: "fill" }, h("div", { lang: "es" }, w.es), h("div", { class: "muted small" }, w.en)), btn("Practice", () => go("spanish"), "quiet")))));
    lists.replaceChildren(...out);
  };

  const drawFoot = (R) => {
    const has = (name) => R?.social.some((s) => s.network === name) || S.accounts.social?.accounts?.some((a) => a.network === name);
    const all = [["Email", R?.email || S.accounts.mail.length, "email"], ["Calendar", R?.jobs.length || S.accounts.calendars.length, "calendar"], ["Google listing", R?.google.length, "home"], ["Instagram", has("Instagram"), "social"], ["YouTube", has("YouTube"), "social"], ["TikTok", has("TikTok"), "social"], ["Bank", S.bankLinked || S.moneyNow, "money"]];
    const on = all.filter((x) => x[1]).map((x) => x[0]);
    const off = all.filter((x) => !x[1]);
    foot.replaceChildren(h("p", { class: "muted small" }, on.length ? `Reporting: ${on.join(", ")}.` : "Nothing is reporting yet."),
      ...(off.length ? [h("div", { class: "row wrap muted small" }, "Not connected:", off.map(([name, , to]) => (to === "home" ? h("span", { class: "plain" }, name) : btn(name, () => go(to), "quiet"))))] : []));
  };

  const seen = {};
  /** Redraws a part only when what it shows has changed, so a chart being read stays put. */
  const part = (name, key, draw) => {
    const k = JSON.stringify(key);
    if (seen[name] === k) return;
    seen[name] = k;
    draw();
  };
  return { el, update: () => {
    const R = S.center.report;
    const jobs = allJobs();
    const next = jobs.find((j) => j.end > Date.now());
    const shown = next ? localDay(new Date(Math.max(next.start, new Date().setHours(0, 0, 0, 0)))) : null;
    // A job that began on an earlier day and still runs has no row of its own today.
    const day = shown && jobs.some((j) => localDay(new Date(j.start)) === shown) ? shown : null;
    const now = Math.floor(Date.now() / 3e5);
    part("figures", [localDay(), day, R?.at, jobs.length, S.tasks, S.accounts, S.moneyNow], () => drawFigures(R, jobs, day));
    part("asks", [localDay(), S.center.asks, S.tasks], drawAsks);
    part("day", [now, day, R?.at, jobs.length], () => drawDay(jobs, day));
    part("charts", [localDay(), R?.at, jobs.length], () => drawCharts(R, jobs));
    part("lists", [localDay(), R?.at, S.food, S.spanish.words.find((x) => !x.known)], () => drawLists(R));
    part("foot", [R?.at, S.accounts, S.bankLinked], () => drawFoot(R));
  } };
}
