"use strict";
// Starts Homebase on a phone: the picture behind it, the hologram, the tabs, and what is on screen.

const $view = document.getElementById("view");
const $over = document.getElementById("over");
const $notice = document.getElementById("notice");
const TABS = [
  { id: "home", name: "Home", icon: "home", view: viewHome },
  { id: "tasks", name: "Tasks", icon: "tasks", view: viewTasks },
  { id: "day", name: "Day", icon: "calendar", view: viewDay },
  { id: "videos", name: "Videos", icon: "videos", view: viewVideos },
  { id: "spanish", name: "Spanish", icon: "spanish", view: viewSpanish },
];
const draft = { ask: "", task: "" }; // what is typed but not sent yet
let tab = "home";
let refresh = () => {};
let over = null;

const show = (el) => { $view.replaceChildren(el); $view.scrollTop = 0; };
function go(id, more) {
  tab = id;
  closeOver();
  document.getElementById("nav").replaceChildren(...TABS.map((t) => h("button", { type: "button", "aria-current": t.id === id ? "page" : false, onclick: () => go(t.id) }, icon(t.icon, 22), t.name)));
  refresh = TABS.find((t) => t.id === id).view(more);
  refresh("tab");
}
/** Draws again whatever depends on the thing that changed. */
function changed(what) {
  if (what === "lost") return notice("Homebase can't reach your saved data right now.");
  if (what === "start") {
    notice(S.saved ? "" : "You are not signed in to Claude here, so nothing you change is saved.");
    Agent.sweep();
    Spanish.tick();
  }
  if (["set", "start"].includes(what)) Look.dress();
  if (what !== "live") Look.show();
  refresh(what);
  over?.update?.(what);
}
function notice(text) {
  $notice.textContent = text;
  $notice.hidden = !text;
}

function openOver(title, body, { kind = "", closed, update } = {}) {
  closeOver();
  over = { closed, update };
  $over.className = kind;
  $over.replaceChildren(h("header", {}, h("h1", {}, title), round("close", "Close", closeOver)), body);
  $over.hidden = false;
  $over.scrollTop = 0;
}
function closeOver() {
  over?.closed?.();
  over = null;
  $over.hidden = true;
  $over.replaceChildren();
}
let toastTimer = 0;
function toast(text, action, run) {
  const el = document.getElementById("toast");
  el.replaceChildren(text, ...(action ? [btn(action, () => { el.classList.remove("on"); run(); }, "quiet")] : []));
  el.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("on"), 5000);
}
addEventListener("keydown", (e) => e.key === "Escape" && closeOver());

/** The hologram and the round display it stands on. One of each, moved into Home when that is open. */
const Look = (() => {
  const holo = h("canvas", { class: "holo" });
  const ring = h("canvas", { class: "core" });
  let head = null;
  try { head = makeHologram(holo); } catch (err) { console.warn("Hologram is off:", err); }
  const core = makeCore(ring);
  const showing = () => {
    const data = coreData({ ...S, events: S.events ?? [], mainBusy: S.busy });
    data.helpers = Object.keys(HELPERS).map((id) => {
      const jobs = S.jobs.filter((j) => j.agent === id);
      return jobs.some((j) => j.status === "running") ? "running" : jobs.at(-1)?.status === "failed" ? "trouble" : "";
    });
    core.set(data);
    if (state !== S.voice.state) head?.set((state = S.voice.state));
  };
  let state = "";
  return {
    holo, core: ring, show: showing,
    dress() {
      if (!THEMES.includes(S.set.theme)) S.set.theme = "rain";
      document.documentElement.dataset.theme = S.set.theme;
      core.dress();
      head?.dress();
    },
    level(n) { head?.level(n); core.level(n); },
    appear: () => head?.appear(),
    run: () => requestAnimationFrame(() => { head?.run(); core.draw(); }),
  };
})();
addEventListener("resize", Look.run);
// The viewer writes its own light or dark theme in the same place. Homebase keeps its color.
new MutationObserver(() => document.documentElement.dataset.theme !== S.set.theme && Look.dress()).observe(document.documentElement, { attributeFilter: ["data-theme"] });

/** The city in the rain. Its pictures are fetched as data, so the graphics chip may read them. */
async function city() {
  const get = async (name) => URL.createObjectURL(await (await fetch(name)).blob());
  const [soft, sharp] = await Promise.all(["scene-soft.jpg", "scene-sharp.jpg"].map(get));
  const el = document.getElementById("rain");
  el.hidden = !(await Rain.start(el, () => [{ x: -30, y: -30, w: innerWidth + 60, h: innerHeight + 60, r: 0 }], { soft, sharp }, { scale: 1, wait: 50 }));
  el.addEventListener("rainlost", () => (el.hidden = true));
  Rain.draw();
}
city().catch((err) => console.warn("Rain is off:", err));

// A new version of the page starts where the last one was, with what was typed.
const hot = window.claude?.hot;
const begin = (was) => {
  Object.assign(draft, was?.draft);
  Look.dress();
  go(TABS.some((t) => t.id === was?.tab) ? was.tab : "home");
  Store.start(changed).catch(() => changed("lost"));
  Accounts.load("events");
  Accounts.load("mail");
};
hot?.snapshot?.(() => ({ tab, draft }));
if (hot?.ready) hot.ready(begin);
else begin(hot?.data);

setInterval(() => {
  if (document.hidden) return;
  Spanish.tick();
  Agent.sweep();
  changed("clock");
}, 60e3);
let left = 0;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) return void (left = Date.now());
  if (Date.now() - left < 120e3) return;
  Accounts.load("events");
  Accounts.load("mail");
});
