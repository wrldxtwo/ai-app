/** What the person changed about the app itself: tabs, colors, text size, extra styling and pages of their own. Every change can be undone. */
import crypto from "node:crypto";

export const BUILT_IN_TABS = [["home", "Home"], ["claude", "Claude"], ["tasks", "Tasks"], ["calendar", "Calendar"], ["food", "Food"], ["email", "Email"], ["social", "Social"], ["videos", "Videos"], ["spanish", "Spanish"], ["research", "Research"], ["ideas", "App ideas"], ["money", "Money"], ["pc", "PC stats"], ["build", "Change app"], ["settings", "Settings"]];
const ALWAYS = ["home", "settings"]; // hiding these would leave no way back
const LOOK = ["theme", "scene", "glass", "ring", "orb"]; // kept with the ring's own settings
const KEEP = 30;
const EMPTY = { order: [], hidden: [], names: {}, pages: [], accent: null, second: null, background: null, textSize: 100, startTab: "home", css: "" };

// ---------- colors ----------

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hex = (c) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
const mix = (a, b, t) => hex(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * t));
const light = (c) => {
  const [r, g, b] = rgb(c).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const color = (c) => {
  if (!/^#[0-9a-f]{6}$/i.test(c)) throw new Error("A color has to look like #8fdcf7.");
  return c.toLowerCase();
};
/** Text and lines are drawn in these colors, so they have to stand out from the dark glass. */
export function bright(c) {
  let out = color(c);
  while (light(out) < 0.3) out = mix(out, "#ffffff", 0.08);
  return out;
}
/** Text is light, so whatever is behind it has to stay dark. */
export function dark(c) {
  let out = color(c);
  while (light(out) > 0.022) out = mix(out, "#000000", 0.1);
  return out;
}

export class Design {
  /** @param {{settings: () => any, changed: () => void, look: () => any, setLook: (patch: any) => void}} deps */
  constructor(deps) {
    this.d = deps;
  }
  get now() {
    return { ...EMPTY, ...this.d.settings().design };
  }
  get past() {
    return this.d.settings().designPast ?? [];
  }

  /** Every tab in order, hidden ones included. */
  tabs(d = this.now) {
    const all = [...BUILT_IN_TABS.map(([id, name]) => ({ id, name, page: false })), ...d.pages.map((p) => ({ id: p.id, name: p.name, page: true }))];
    // New pages go just above Settings until they are moved.
    const usual = [...all.filter((t) => t.id !== "settings"), all.find((t) => t.id === "settings")];
    const sorted = [...d.order.map((id) => usual.find((t) => t.id === id)).filter(Boolean)];
    for (const [i, t] of usual.entries())
      if (!sorted.includes(t)) {
        const before = usual.slice(0, i).reverse().find((x) => sorted.includes(x));
        const settings = sorted.findIndex((x) => x.id === "settings");
        sorted.splice(t.page && settings >= 0 ? settings : before ? sorted.indexOf(before) + 1 : 0, 0, t);
      }
    return sorted.map((t) => ({ ...t, name: d.names[t.id] ?? t.name, hidden: d.hidden.includes(t.id) }));
  }

  view() {
    const d = this.now;
    const vars = {};
    if (d.accent) Object.assign(vars, { "--accent": d.accent, "--glow": mix(d.accent, "#000000", 0.35), "--on-accent": mix(d.accent, "#000000", 0.88) });
    if (d.second) vars["--second"] = d.second;
    if (d.background) Object.assign(vars, { "--bg": d.background, "--panel": mix(d.background, "#ffffff", 0.05) });
    return { tabs: this.tabs(), pages: d.pages, vars, accent: d.accent, second: d.second, background: d.background, textSize: d.textSize, startTab: d.startTab, css: d.css, canUndo: this.past.length > 0, changed: JSON.stringify(d) !== JSON.stringify(EMPTY) };
  }

  tab(id) {
    const t = this.tabs().find((x) => x.id === id);
    if (!t) throw new Error(`There is no tab called ${id}.`);
    return t;
  }

  save(next, look = null) {
    const s = this.d.settings();
    const was = { design: s.design ?? null, ...(look && { look: Object.fromEntries(LOOK.map((k) => [k, this.d.look()[k]])) }) };
    s.designPast = [...this.past, was].slice(-KEEP);
    s.design = next;
    if (look) this.d.setLook(look);
    this.d.changed();
  }

  /** Makes one change, however many parts it has, so that one undo takes all of it back. */
  change(patch) {
    const d = structuredClone(this.now);
    for (const t of patch.tabs ?? []) {
      this.tab(t.id);
      if (t.hidden && ALWAYS.includes(t.id)) throw new Error(`${this.tab(t.id).name} has to stay, or there would be no way back.`);
      if (t.hidden !== undefined) d.hidden = [...d.hidden.filter((x) => x !== t.id), ...(t.hidden ? [t.id] : [])];
      if (t.name !== undefined) {
        const name = String(t.name).trim().slice(0, 24);
        const page = d.pages.find((p) => p.id === t.id);
        if (page && name) page.name = name;
        else if (name) d.names[t.id] = name;
        else delete d.names[t.id];
      }
      if (t.position !== undefined) {
        const ids = this.tabs(d).map((x) => x.id).filter((x) => x !== t.id);
        ids.splice(Math.max(0, Math.min(ids.length, t.position)), 0, t.id);
        d.order = ids;
      }
    }
    // A ready-made color replaces the person's own colors.
    if (patch.theme) Object.assign(d, { accent: null, second: null, background: null });
    if (patch.accent !== undefined) d.accent = patch.accent && bright(patch.accent);
    if (patch.second !== undefined) d.second = patch.second && bright(patch.second);
    if (patch.background !== undefined) d.background = patch.background && dark(patch.background);
    if (patch.textSize !== undefined) d.textSize = Math.round(Math.max(85, Math.min(140, Number(patch.textSize) || 100)));
    if (patch.startTab !== undefined) d.startTab = this.tab(patch.startTab).id;
    if (patch.css !== undefined) d.css = this.checkCss(patch.css ?? "");
    if (d.hidden.includes(d.startTab)) d.startTab = "home";
    const look = Object.fromEntries(LOOK.filter((k) => patch[k] !== undefined).map((k) => [k, patch[k]]));
    this.save(d, Object.keys(look).length ? look : null);
    return this.view();
  }

  checkCss(css) {
    if (css.length > 20000) throw new Error("That is too much styling. Keep it under 20,000 characters.");
    if (/@import|url\s*\(|image-set|expression/i.test(css)) throw new Error("Styling can't load files or links.");
    return css.trim();
  }

  /** Adds a page of the person's own, or changes one. */
  savePage({ id, name, text }) {
    const d = structuredClone(this.now);
    let page = d.pages.find((p) => p.id === id);
    if (id && !page) throw new Error("That page is gone.");
    if (!page) {
      if (d.pages.length >= 12) throw new Error("There is room for 12 pages of your own. Delete one first.");
      if (!name?.trim()) throw new Error("Give the page a name.");
      page = { id: `page-${crypto.randomBytes(4).toString("hex")}`, name: "", text: "" };
      d.pages.push(page);
    }
    if (name?.trim()) page.name = name.trim().slice(0, 24);
    if (text !== undefined) page.text = String(text).slice(0, 50000);
    this.save(d);
    return page;
  }
  removePage(id) {
    const d = structuredClone(this.now);
    if (!d.pages.some((p) => p.id === id)) throw new Error("That page is gone.");
    d.pages = d.pages.filter((p) => p.id !== id);
    for (const k of ["order", "hidden"]) d[k] = d[k].filter((x) => x !== id);
    if (d.startTab === id) d.startTab = "home";
    this.save(d);
  }

  undo() {
    const s = this.d.settings();
    const was = this.past.at(-1);
    if (!was) return false;
    s.designPast = this.past.slice(0, -1);
    s.design = was.design;
    if (was.look) this.d.setLook(was.look);
    this.d.changed();
    return true;
  }
  /** Back to how Homebase came. Pages stay, because they hold the person's own writing. */
  reset() {
    this.save({ ...structuredClone(EMPTY), pages: this.now.pages });
  }
}
