import { Commands } from "../lib/commands.js";
import { Design } from "../lib/design.js";

/** A Monday, used as today. */
export const NOW = new Date(2026, 11, 28, 9, 30); // a Monday

export function rig() {
  const did = [];
  const task = (id, text, due = null) => ({ id, text, due, done: false });
  const hub = {
    tasks: [task("a", "Call the landlord", "2026-12-20"), task("b", "Post Nine Towns episode 1", "2026-12-28")],
    jobs: [], settings: {},
    addTask(text, due) { const t = task(`t${this.tasks.length}`, text, due); this.tasks.push(t); return t; },
    updateTask(id, patch) { Object.assign(this.tasks.find((t) => t.id === id), patch); },
    removeTask(id) { this.tasks = this.tasks.filter((t) => t.id !== id); },
    send: (t, o) => did.push(["send", t, o.voice]),
    askAgent: (a, t) => did.push(["ask", a, t]),
    moneyView: () => ({ month: "2026-12", spent: 412.4 }),
  };
  const words = [{ es: "Gracias", en: "Thank you", example: "Gracias por todo.", exampleEn: "Thanks for everything.", known: false }, { es: "el agua", en: "water", example: "Quiero agua.", exampleEn: "I want water.", known: false }];
  const spanish = { view: () => ({ words }), setKnown: (es, known) => { words.find((w) => w.es === es).known = known; }, more: async () => {} };
  const start = +new Date(2026, 11, 28, 14, 30);
  const accounts = { events: () => [{ day: "2026-12-28", title: "Dentist", start, end: start + 36e5 }], view: () => ({ calendars: [{}], mail: [{ messages: [{ unread: true, at: 1, from: "Mia", subject: "Lunch" }] }] }) };
  const look = { theme: "rain", scene: "tokyo", glass: 10, ring: 520, orb: 96 };
  const design = new Design({ settings: () => hub.settings, changed: () => {}, look: () => look, setLook: (p) => Object.assign(look, p) });
  const c = new Commands({ hub, design, spanish, accounts, now: () => NOW, videos: () => [{ id: "v1", name: "mail-from-tomorrow-small" }, { id: "v2", name: "inthistown-ep1" }], pc: () => ({ cpu: 12, ram: { used: 4, total: 16 }, disk: null }), show: (...a) => did.push(["show", ...a]), app: (...a) => did.push(["app", ...a]), food: { goals: { calories: 2000 }, day: () => ({ eaten: [1], total: { calories: 640, protein: 40, carbs: 60, fat: 20 } }) }, skills: () => [{ id: "s", name: "Morning brief" }], card: () => ({ files: 3, size: "2 GB" }), copyCard: () => did.push(["copy"]) });
  return { c, hub, did, words, design, look };
}
