/**
 * The business report on Home. Claude reads the person's email, calendar, Google listing and social accounts in their
 * Claude project and leaves the result as one file in a folder on the desktop. Homebase only reads that file.
 * The text in it was partly written by other people, so every part is checked and shown as plain text.
 */
import fs from "node:fs";
import path from "node:path";

const MAX_BYTES = 2e6;
const KEEP_ANSWERS = 120 * 864e5;
const PAID = ["full", "part", "none", "warranty"];

const text = (v, max = 200) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const count = (v) => (v != null && v !== "" && Number.isFinite(Number(v)) ? Math.max(0, Math.round(Number(v))) : null);
const when = (v) => {
  const ms = typeof v === "string" ? Date.parse(v) : NaN;
  return Number.isNaN(ms) ? null : ms;
};
const link = (v) => (typeof v === "string" && v.length < 2000 && /^https:\/\/[^\s"<>]+$/.test(v) ? v : null);
const rows = (v, max, make) => (Array.isArray(v) ? v.slice(0, max).filter((x) => x && typeof x === "object").map(make).filter(Boolean) : []);

/** Keeps the parts that make sense and leaves out the rest. Throws only when the file isn't a report at all. */
export function readReport(raw) {
  const r = JSON.parse(raw.replace(/^\uFEFF/, ""));
  const at = when(r?.at);
  if (r?.version !== 1 || !at) throw new Error("not a report");
  return {
    at,
    business: text(r.business, 60),
    brief: text(r.brief, 600),
    asks: rows(r.asks, 20, (a) => {
      const id = text(a.id, 120);
      const ask = text(a.ask, 160);
      return id && ask ? { id, ask, todo: text(a.todo, 160) || ask, why: text(a.why, 240), by: when(a.by), url: link(a.url) } : null;
    }),
    jobs: rows(r.jobs, 600, (j) => {
      const start = when(j.start);
      const end = when(j.end);
      const id = text(j.id, 120);
      return id && start && end >= start ? { id, title: text(j.title, 120) || "Job", start, end, paid: PAID.includes(j.paid) ? j.paid : "none", url: link(j.url) } : null;
    }).sort((a, b) => a.start - b.start),
    google: rows(r.google, 24, (m) => (/^\d{4}-(0[1-9]|1[0-2])$/.test(m.month) ? { month: m.month, calls: count(m.calls), directions: count(m.directions), website: count(m.website), views: count(m.views) } : null))
      .sort((a, b) => a.month.localeCompare(b.month)),
    reviews: rows(r.reviews, 12, (v) => {
      const stars = count(v.stars);
      return text(v.name, 80) && stars >= 1 && stars <= 5 ? { name: text(v.name, 80), stars, at: when(v.at), text: text(v.text, 300), url: link(v.url) } : null;
    }),
    email: r.email && typeof r.email === "object" ? {
      address: text(r.email.address, 120),
      unread: count(r.email.unread),
      span: text(r.email.span, 40),
      items: rows(r.email.items, 12, (m) => (text(m.subject) ? { from: text(m.from, 80), subject: text(m.subject, 160), note: text(m.note, 240), at: when(m.at), url: link(m.url) } : null)),
    } : null,
    social: rows(r.social, 12, (s) => (text(s.handle, 80) ? {
      network: text(s.network, 40), handle: text(s.handle, 80), followers: count(s.followers), posts: count(s.posts), url: link(s.url),
      days: rows(s.days, 60, (d) => (/^\d{4}-\d\d-\d\d$/.test(d.day) ? { day: d.day, views: count(d.views) ?? 0, reach: count(d.reach) ?? 0 } : null)),
    } : null)),
    note: text(r.note, 300),
  };
}

const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();

export class Center {
  /** @param {{store: any, file: string, addTask: (text: string, due: string) => any, removeTask: (id: string) => void, onChange: () => void, now?: () => number}} deps */
  constructor(deps) {
    this.d = deps;
    this.now = deps.now ?? Date.now;
    this.answers = deps.store.load("center", {}).answers ?? {}; // what was asked -> what the person said
    this.report = null;
    this.problem = null;
    this.seen = 0; // when the file last read was written
  }

  /** Looks for a newer report. The last good one stays when the new file can't be read. */
  async check() {
    let info;
    try {
      info = await fs.promises.stat(this.d.file);
    } catch {
      return false;
    }
    if (info.mtimeMs === this.seen) return false;
    try {
      if (info.size > MAX_BYTES) throw new Error("too big");
      this.report = readReport(await fs.promises.readFile(this.d.file, "utf8"));
      this.problem = null;
    } catch {
      this.problem = "The newest report could not be read.";
    }
    this.seen = info.mtimeMs;
    this.d.onChange();
    return true;
  }

  /** What still needs a yes or no: the report's own questions, then each job that should be over by now. */
  asks() {
    if (!this.report) return [];
    const now = this.now();
    const over = this.report.jobs
      .filter((j) => j.end <= now && now - j.end < 3 * 864e5)
      .map((j) => ({ id: `job-${j.id}`, ask: `Is this job finished? ${j.title}`, todo: `Finish the job: ${j.title}`, why: sameDay(j.end, now) ? "It was due to end earlier today" : `It was booked for ${new Date(j.end).toLocaleDateString("en-US", { weekday: "long" })}`, by: null, url: j.url }));
    return [...this.report.asks, ...over].filter((a) => !this.answers[a.id]);
  }

  /** "done" puts it away. "task" puts it on today's list. */
  answer(id, said) {
    const a = this.asks().find((x) => x.id === id);
    if (!a) return; // answered already, or gone from the newest report
    if (!["done", "task"].includes(said)) throw new Error("Choose done or add to my tasks.");
    let task;
    if (said === "task") {
      const d = new Date(this.now());
      task = this.d.addTask(a.todo, `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
    }
    this.answers[id] = { said, at: this.now(), ...(task?.id && { task: task.id }) };
    this.keep();
  }

  /** Brings a question back, for a wrong press, and takes back the task it added. */
  unanswer(id) {
    if (!this.answers[id]) return;
    if (this.answers[id].task) this.d.removeTask(this.answers[id].task);
    delete this.answers[id];
    this.keep();
  }

  keep() {
    for (const [id, a] of Object.entries(this.answers)) if (this.now() - a.at > KEEP_ANSWERS) delete this.answers[id];
    this.d.store.save("center", { answers: this.answers });
    this.d.onChange();
  }

  view() {
    return { report: this.report, asks: this.asks(), problem: this.problem, folder: path.basename(path.dirname(this.d.file)) };
  }

  /** For the voice: a few plain sentences. */
  aloud() {
    if (!this.report) return "";
    const asks = this.asks();
    return [this.report.brief, asks.length ? `${asks.length === 1 ? "One thing needs" : `${asks.length} things need`} an answer. First: ${asks[0].ask}` : ""].filter(Boolean).join(" ");
  }
}
