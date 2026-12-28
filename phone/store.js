"use strict";
// What Homebase remembers. Everything is kept in the person's own private part of the page's database.

const S = {
  ready: false, saved: false, // loaded; and whether changes are really being kept
  tasks: [], chat: [], jobs: [], words: [], food: [], events: null, mail: null, eventsError: "", mailError: "",
  busy: false, live: "", error: "", voice: { state: "waiting" },
  set: { theme: "rain", speak: true, accounts: false, brief: true, briefed: "", goals: {} },
};
const NEWEST = { chat: 80, jobs: 40, food: 400 }; // the rest stay saved but are not loaded
const LISTS = { tasks: "", chat: "/lists/chat", jobs: "/lists/jobs", words: "/lists/words", food: "/lists/food", set: "/lists/settings" };
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const Store = (() => {
  let db = null;
  let root = "";
  const lines = new Map(); // one write at a time for each document
  let onChange = () => {};
  const path = (list, id) => `${root}${LISTS[list]}/${id}`;

  function write(list, id, run) {
    if (!db) return;
    const key = `${list}/${id}`;
    const next = (lines.get(key) ?? Promise.resolve()).then(run).catch((err) => {
      console.warn("Not saved:", err);
      toast("That change could not be saved. Check your connection and try again.");
    });
    lines.set(key, next);
  }
  /** Adds or replaces an item, on screen at once and in the database right after. */
  function put(list, item) {
    const { id, ...data } = item;
    const i = S[list].findIndex((x) => x.id === id);
    if (i < 0) S[list].push(item);
    else S[list][i] = item;
    onChange(list);
    write(list, id, () => db.doc(path(list, id)).set(JSON.parse(JSON.stringify(data))));
    return item;
  }
  function drop(list, id) {
    S[list] = S[list].filter((x) => x.id !== id);
    onChange(list);
    write(list, id, () => db.doc(path(list, id)).delete());
  }
  function settings(change) {
    Object.assign(S.set, change);
    onChange("set");
    write("set", "phone", () => db.doc(path("set", "phone")).set({ ...S.set }));
  }

  async function start(changed) {
    onChange = changed;
    const [d, user] = window.claude?.use ? await Promise.all([claude.use("db"), claude.use("user")]) : [];
    const me = d && user ? await user.id() : null;
    if (!me) {
      S.ready = true;
      return onChange("start");
    }
    db = d;
    root = `data/users/${me}`;
    const waiting = new Set(Object.keys(LISTS));
    const arrived = (list, snap) => {
      if (snap.metadata?.fromCache) return;
      waiting.delete(list);
      if (!waiting.size && !S.ready) {
        S.ready = S.saved = true;
        onChange("start");
      }
    };
    const failed = (err) => {
      console.warn("Not loaded:", err);
      onChange("lost");
    };
    for (const list of Object.keys(LISTS)) {
      const all = db.collection(root + LISTS[list]);
      const query = NEWEST[list] ? all.orderBy("at", "desc").limit(NEWEST[list]) : all;
      query.onSnapshot((snap) => {
        const items = snap.docs.map((x) => ({ ...x.data(), id: x.id }));
        if (list === "set") Object.assign(S.set, items.find((x) => x.id === "phone"));
        else S[list] = items.sort((a, b) => a.at - b.at);
        delete S.set.id;
        arrived(list, snap);
        onChange(list);
      }, failed);
    }
  }
  return { start, put, drop, settings };
})();
