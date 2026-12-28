"use strict";
const api = window.homebase;
const $hud = document.getElementById("hud");
const C = 280; // center of the 560 by 560 drawing
/** The ring has a segment for each tab that isn't hidden. Home is the middle, and Settings has its own button. */
let SEGMENTS = [];
let STEP = 30;
const MOST = 14; // more than this and the names no longer fit
let S = null;
let pc = null;
let mode = null;
let dressed = "";
let reach = 262; // clickable radius in drawing units

function svg(tag, props = {}, ...kids) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (v != null) el.setAttribute(k, v);
  }
  el.append(...kids);
  return el;
}
const label = (cls, x, y, text) => {
  const t = svg("text", { class: cls, x, y });
  t.textContent = text;
  return t;
};
/** Point at an angle in degrees, clockwise from the top. */
const at = (deg, r) => [C + r * Math.sin((deg * Math.PI) / 180), C - r * Math.cos((deg * Math.PI) / 180)];
const arc = (r, from, to) => `M${at(from, r)} A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${at(to, r)}`;
/** A ring segment whose side gaps are the same width at both edges. */
function wedge(mid, r1, r2, gap = 5) {
  const half = (r) => STEP / 2 - (Math.asin(gap / 2 / r) * 180) / Math.PI;
  const [a, b] = [half(r1), half(r2)];
  return `M${at(mid - b, r2)} A${r2} ${r2} 0 0 1 ${at(mid + b, r2)} L${at(mid + a, r1)} A${r1} ${r1} 0 0 0 ${at(mid - a, r1)} Z`;
}
const layer = (cls, ...kids) => svg("svg", { viewBox: "0 0 560 560", class: cls }, ...kids);

function gradient(id, stops) {
  return svg("radialGradient", { id, gradientUnits: "userSpaceOnUse", cx: C, cy: C, r: 240 },
    ...stops.map(([offset, color, opacity]) => svg("stop", { offset, "stop-color": color, "stop-opacity": opacity })));
}
const linear = (id, x2, y2, stops) => svg("linearGradient", { id, x1: 0, y1: 0, x2, y2 },
  ...stops.map(([offset, opacity]) => svg("stop", { offset, "stop-color": "#fff", "stop-opacity": opacity })));
const defs = () => svg("defs", {},
  gradient("seg", [[0.45, "var(--accent)", 0.04], [0.85, "var(--glow)", 0.12], [1, "var(--accent)", 0.34]]),
  gradient("hot", [[0.4, "var(--glow)", 0.35], [1, "var(--accent)", 0.6]]),
  gradient("pool", [[0, "var(--glow)", 0.32], [0.6, "var(--glow)", 0.16], [1, "var(--glow)", 0.05]]),
  gradient("ball", [[0, "var(--glow)", 0.75], [0.26, "var(--glow)", 0.3], [mode === "orb" ? 0.85 : 0.41, "var(--accent)", 0.3]]),
  linear("sheen", 0.7, 1, [[0, 0.24], [0.4, 0.03], [1, 0.07]]));

const agentJobs = (id) => S.jobs.filter((j) => j.agent === id);
function reading(id) {
  if (id === "tasks") {
    const n = S.tasks.filter((t) => !t.done).length;
    return [n ? `${n} open` : "All done"];
  }
  if (id === "calendar") {
    const now = Date.now();
    const today = S.events.filter((e) => e.day === localDay() && e.end > now).length;
    return [S.accounts.calendars.length ? (today ? `${today} today` : "Free today") : ""];
  }
  if (id === "email") {
    const n = S.accounts.mail.reduce((sum, m) => sum + m.messages.filter((x) => x.unread).length, 0);
    return [S.accounts.mail.length ? (n ? `${n} new` : "No new") : ""];
  }
  if (id === "social") {
    const n = (S.accounts.social?.accounts ?? []).reduce((sum, a) => sum + a.followers, 0);
    return [n ? n.toLocaleString() : ""];
  }
  if (id === "spanish") return [`${S.spanish.words.filter((w) => !w.known).length} to learn`];
  if (id === "pc") return [pc ? `CPU ${pc.cpu}%` : "Live"];
  if (["research", "ideas", "money"].includes(id)) {
    const jobs = agentJobs(id);
    if (jobs.some((j) => j.status === "running" || j.status === "queued")) return ["Working", "running"];
    const last = jobs.at(-1);
    if (last && ["failed", "paused"].includes(last.status)) return ["Needs you", "trouble"];
    return [last ? "Ready" : ""];
  }
  return [""];
}
const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const clock = () => new Date().toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
const activity = () => {
  const n = S.jobs.filter((j) => j.status === "running").length;
  if (S.senses.using) return S.senses.using === "screen" ? "Looking at your screen" : "Using the camera";
  if (S.voice.on && S.voice.state !== "waiting") return VOICE_WORDS[S.voice.state];
  return S.mainBusy ? "Working on it" : n ? `${n} ${n === 1 ? "job" : "jobs"} running` : S.voice.on ? `Say “${S.voice.name[0].toUpperCase()}${S.voice.name.slice(1)}”` : "Main agent";
};

// ---------- drawing ----------

/** Runs on click or Enter, but not at the end of a drag. */
const press = (fn) => ({ onclick: () => !dragged && fn(), onkeydown: (e) => (e.key === "Enter" || e.key === " ") && fn() });
const open = (tab) => api.call("openTab", tab);

/** The misted window view, as a still picture so the ring costs next to nothing to draw. */
const view = (r) => svg("image", { href: "scene-mist.jpg", x: C - r * 1.8, y: C - r * 1.02, width: r * 3.6, height: r * 2.04, preserveAspectRatio: "xMidYMid slice" });
const roundView = (r) => svg("g", { class: "scene" }, svg("clipPath", { id: "round" }, svg("circle", { cx: C, cy: C, r })), svg("g", { "clip-path": "url(#round)" }, view(r)));

const $voice = document.createElement("canvas");
$voice.className = "voice";
$voice.setAttribute("aria-hidden", "true");
const core = makeCore($voice);
core.detail(0);

function drawRing() {
  const outer = layer("spin");
  for (let d = 0; d < 360; d += 5) {
    const [x1, y1] = at(d, 251);
    const [x2, y2] = at(d, d % 45 ? 255 : 260);
    outer.append(svg("line", { class: "tick", x1, y1, x2, y2 }));
  }
  outer.append(svg("path", { class: "arc", d: arc(258, 12, 74) }), svg("path", { class: "arc warm", d: arc(258, 100, 128) }),
    svg("path", { class: "arc", d: arc(258, 190, 236) }), svg("path", { class: "arc warm", d: arc(258, 284, 300) }));
  const inner = layer("spin back", svg("path", { class: "arc", d: arc(110, 0, 82) }), svg("path", { class: "arc warm", d: arc(110, 120, 150) }),
    svg("path", { class: "arc", d: arc(110, 190, 262) }), svg("path", { class: "arc thin", d: arc(110, 280, 345) }));

  const back = layer("back", svg("circle", { class: "disc", cx: C, cy: C, r: 246 }),
    svg("circle", { class: "rim soft", cx: C, cy: C, r: 245 }), svg("circle", { class: "rim", cx: C, cy: C, r: 245 }));
  const cut = svg("clipPath", { id: "cut" }, ...SEGMENTS.map((_, i) => svg("path", { d: wedge(i * STEP, 122, 237, 9) })));
  const face = layer("face", defs(), cut, svg("g", { class: "scene", "clip-path": "url(#cut)" }, view(246)));
  SEGMENTS.forEach(({ id, name, page }, i) => {
    const mid = i * STEP;
    const [x, y] = at(mid, 184);
    face.append(svg("g", { class: "seg", "data-id": id, tabindex: 0, role: "button", "aria-label": name, ...press(() => open(id)) },
      svg("path", { class: "tint", d: wedge(mid, 122, 237, 9) }), svg("path", { class: "shape", d: wedge(mid, 122, 237, 9) }),
      svg("path", { class: "sheen", d: wedge(mid, 122, 237, 9) }), svg("path", { class: "lit", d: arc(236, mid - 12, mid + 12) }), icon(page ? "page" : id, 29, [x, y - 19]), label("", x, y + 15, name.length > 11 ? `${name.slice(0, 10)}…` : name), label("value", x, y + 31, "")));
  });
  const front = layer("front");
  front.append(svg("g", { class: "core", tabindex: 0, role: "button", "aria-label": "Home, talk to the main agent", ...press(() => (open("home"), S.voice.on && api.call("voiceTalk"))) },
    svg("circle", { class: "halo", cx: C, cy: C, r: 98 }), roundView(98), svg("circle", { class: "tint", cx: C, cy: C, r: 98 }), svg("circle", { class: "ball", cx: C, cy: C, r: 98 }), svg("circle", { class: "rim", cx: C, cy: C, r: 98 }),
    label("time", C, C + 6, ""), label("state", C, C + 29, "")));
  const [sx, sy] = at(45, 262);
  face.append(svg("g", { class: "shrink", tabindex: 0, role: "button", "aria-label": "Shrink to the small orb", ...press(() => api.call("hudMode", "orb")) },
    svg("circle", { cx: sx, cy: sy, r: 15 }), icon("shrink", 15, [sx, sy])));
  const [gx, gy] = at(-45, 262);
  face.append(svg("g", { class: "shrink", "data-id": "settings", tabindex: 0, role: "button", "aria-label": "Settings", ...press(() => open("settings")) },
    svg("circle", { cx: gx, cy: gy, r: 15 }), icon("settings", 16, [gx, gy])));
  $hud.replaceChildren(back, outer, face, inner, $voice, front);
  reach = 272;
}

function drawOrb() {
  const face = layer("face", defs());
  face.append(svg("g", { class: "core", tabindex: 0, role: "button", "aria-label": "Open the ring", ...press(() => api.call("hudMode", "ring")) },
    svg("circle", { class: "rim soft", cx: C, cy: C, r: 214 }), roundView(206), svg("circle", { class: "tint", cx: C, cy: C, r: 206 }), svg("circle", { class: "ball", cx: C, cy: C, r: 206 }), svg("circle", { class: "rim", cx: C, cy: C, r: 206 }),
    label("time", C, C + 34, "")));
  const turning = layer("spin back", svg("path", { class: "arc", d: arc(240, 0, 100) }), svg("path", { class: "arc warm", d: arc(240, 130, 160) }), svg("path", { class: "arc", d: arc(240, 200, 320) }));
  $hud.replaceChildren(face, $voice, turning);
  reach = 250;
}

function update() {
  if (!S) return;
  document.documentElement.dataset.theme = S.hud.theme;
  document.documentElement.style.setProperty("--solid", `${100 - S.hud.glass}%`);
  wear(S.design.vars);
  const tabs = S.design.tabs.filter((t) => !t.hidden && !["home", "settings"].includes(t.id)).slice(0, MOST);
  if (mode !== S.hud.mode || JSON.stringify(tabs) !== JSON.stringify(SEGMENTS)) {
    mode = S.hud.mode;
    SEGMENTS = tabs;
    STEP = 360 / Math.max(3, tabs.length);
    (mode === "orb" ? drawOrb : drawRing)();
  }
  const look = JSON.stringify([S.hud.theme, S.design.vars, mode]);
  if (dressed !== look) {
    dressed = look;
    core.dress();
  }
  core.set(coreData(S));
  Sound.listen(S.voice.on);
  const busy = S.mainBusy || S.jobs.some((j) => j.status === "running");
  $hud.className = `${mode}${S.hud.scene === "tokyo" ? " tokyo" : ""}${busy ? " busy" : ""}`;
  // The orb is small, so it shows hours and minutes without AM or PM.
  $hud.querySelector(".time").textContent = mode === "orb" ? clock().replace(/\s?[AP]M/i, "") : clock();
  if (mode === "orb") return;
  $hud.querySelector(".state").textContent = activity();
  for (const seg of $hud.querySelectorAll(".seg")) {
    const [text, state] = reading(seg.dataset.id);
    seg.querySelector(".value").textContent = text;
    seg.setAttribute("class", `seg ${state ?? ""}${S.hud.openTab === seg.dataset.id ? " open" : ""}`);
  }
}

// ---------- moving and resizing ----------

let down = null;
let dragged = false;
let through = false;
const inside = (e) => Math.hypot(e.clientX - innerWidth / 2, e.clientY - innerHeight / 2) <= (reach / 560) * innerWidth;

addEventListener("pointerdown", (e) => {
  dragged = false;
  if (e.button === 0) down = { x: e.screenX, y: e.screenY, id: e.pointerId };
});
addEventListener("pointermove", (e) => {
  if (down && !dragged && Math.hypot(e.screenX - down.x, e.screenY - down.y) > 5) {
    dragged = true;
    $hud.setPointerCapture(down.id);
    api.call("hudDrag", true);
  }
  if (!down && mode === "ring") lean(e.clientX / innerWidth - 0.5, e.clientY / innerHeight - 0.5);
  // The window is square but the ring is round: let clicks in the corners reach whatever is behind.
  if (!down && inside(e) === through) {
    through = !through;
    api.call("hudThrough", through);
  }
});
const lean = (x, y) => {
  $hud.style.setProperty("--ry", `${x * 26}deg`);
  $hud.style.setProperty("--rx", `${y * -26}deg`);
};
document.addEventListener("pointerleave", () => {
  $hud.style.removeProperty("--ry");
  $hud.style.removeProperty("--rx");
});
const drop = () => {
  if (down && dragged) {
    api.call("hudDrag", false);
    setTimeout(() => (dragged = false), 0); // after the click that ends the drag
  }
  down = null;
};
addEventListener("pointerup", drop);
addEventListener("pointercancel", drop);
addEventListener("wheel", (e) => {
  if (S) api.call("hudSet", { [mode]: S.hud[mode] - Math.sign(e.deltaY) * (mode === "orb" ? 8 : 20) });
}, { passive: true });
addEventListener("contextmenu", (e) => {
  e.preventDefault();
  api.call("hudMenu");
});
addEventListener("keydown", (e) => e.key === "Escape" && mode === "ring" && api.call("hudMode", "orb"));

api.onState((s) => {
  S = s;
  update();
});
api.onAudio(Sound.play);
api.onHush(Sound.hush);
api.onPhoto(Sight.photo);
Sound.onLevel = (n) => {
  core.level(n);
  if (S.voice.state !== "waiting") api.level(n);
};
api.onStats((p) => {
  pc = p;
  update();
});
setInterval(update, 5000);
api.call("state").then((s) => {
  S = s;
  update();
});
