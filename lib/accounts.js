import crypto from "node:crypto";
import { cleanLink, fetchCalendar } from "./calendar.js";
import { fetchInbox, fetchMessage, serviceFor } from "./mail.js";
import { fetchSocial } from "./social.js";

const MINUTE = 60e3;
const EVERY = { calendar: 15 * MINUTE, mail: 10 * MINUTE, social: 12 * 60 * MINUTE };
const id = () => crypto.randomBytes(4).toString("hex");

/** Calendars, inboxes and social accounts. Everything here only reads. */
export class Accounts {
  /**
   * @param {{store: import("./store.js").Store, secrets: {get: (n: string) => string | null, set: (n: string, v: string | null) => void},
   *   onChange: () => void, readers?: Partial<{calendar: any, inbox: any, message: any, social: any}>}} deps
   */
  constructor({ store, secrets, onChange, readers = {} }) {
    this.store = store;
    this.secrets = secrets;
    this.onChange = onChange;
    this.read = { calendar: fetchCalendar, inbox: fetchInbox, message: fetchMessage, social: fetchSocial, ...readers };
    this.data = { calendars: [], mail: [], social: null, ...store.load("accounts", {}) };
    this.busy = new Set();
  }

  changed() {
    this.store.save("accounts", this.data);
    this.onChange();
  }

  view() {
    return { ...this.data, reading: [...this.busy] };
  }

  /** Reads one source into `item`, remembering any problem on it. */
  async refresh(item, key, load, strict = false) {
    if (this.busy.has(key)) return;
    this.busy.add(key);
    this.onChange();
    try {
      Object.assign(item, await load(), { problem: null });
    } catch (err) {
      item.problem = err.message;
      if (strict) throw err;
    } finally {
      item.at = Date.now();
      this.busy.delete(key);
      this.changed();
    }
  }

  refreshCalendar(c, strict) {
    return this.refresh(c, c.id, async () => ({ events: await this.read.calendar(this.secrets.get(`calendar-${c.id}`)) }), strict);
  }
  mailLogin(m) {
    return { address: m.address, password: this.secrets.get(`mail-${m.id}`) };
  }
  refreshMail(m, strict) {
    return this.refresh(m, m.id, async () => ({ messages: await this.read.inbox(this.mailLogin(m)) }), strict);
  }
  refreshSocial(strict) {
    const s = this.data.social;
    return this.refresh(s, "social", async () => ({ accounts: await this.read.social(this.secrets.get("social")) }), strict);
  }

  tick(now = Date.now(), force = false) {
    const due = (x, kind) => force || now - (x.at ?? 0) >= EVERY[kind];
    const work = [
      ...this.data.calendars.filter((c) => due(c, "calendar")).map((c) => this.refreshCalendar(c)),
      ...this.data.mail.filter((m) => due(m, "mail")).map((m) => this.refreshMail(m)),
    ];
    if (this.data.social && due(this.data.social, "social")) work.push(this.refreshSocial());
    return Promise.all(work);
  }

  // Each account is read once before it is kept, so a wrong link or password is caught at once.

  async addCalendar(name, link) {
    const c = { id: id(), name: String(name).trim() || "My calendar", events: [] };
    this.secrets.set(`calendar-${c.id}`, cleanLink(link));
    try {
      await this.refreshCalendar(c, true);
    } catch (err) {
      this.secrets.set(`calendar-${c.id}`, null);
      throw err;
    }
    this.data.calendars.push(c);
    this.changed();
  }

  async addMail(address, password) {
    const clean = String(address).trim().toLowerCase();
    const service = serviceFor(clean);
    if (this.data.mail.some((m) => m.address === clean)) throw new Error("That inbox is already here.");
    // Google shows app passwords in groups of four with spaces that are not part of them.
    const pass = String(password).replace(/\s/g, "");
    if (!pass) throw new Error("Paste the app password too.");
    const m = { id: id(), address: clean, service: service.name, site: service.site, messages: [] };
    this.secrets.set(`mail-${m.id}`, pass);
    try {
      await this.refreshMail(m, true);
    } catch (err) {
      this.secrets.set(`mail-${m.id}`, null);
      throw err;
    }
    this.data.mail.push(m);
    this.changed();
  }

  async linkSocial(key) {
    const clean = String(key).trim();
    if (!clean) throw new Error("Paste the Windsor.ai key first.");
    const accounts = await this.read.social(clean);
    this.secrets.set("social", clean);
    this.data.social = { accounts, at: Date.now(), problem: null };
    this.changed();
  }

  remove(kind, which) {
    if (kind === "social") {
      this.secrets.set("social", null);
      this.data.social = null;
    } else {
      const list = kind === "mail" ? "mail" : "calendars";
      if (!this.data[list].some((x) => x.id === which)) return;
      this.secrets.set(`${kind === "mail" ? "mail" : "calendar"}-${which}`, null);
      this.data[list] = this.data[list].filter((x) => x.id !== which);
    }
    this.changed();
  }

  message(which, uid) {
    const m = this.data.mail.find((x) => x.id === which);
    if (!m) throw new Error("That inbox is no longer here.");
    return this.read.message(this.mailLogin(m), Number(uid));
  }

  events() {
    return this.data.calendars
      .flatMap((c) => c.events.map((e) => ({ ...e, calendar: c.name })))
      .sort((a, b) => a.day.localeCompare(b.day) || Number(b.allDay) - Number(a.allDay) || a.start - b.start);
  }
}
