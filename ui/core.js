"use strict";
/**
 * The core: a round instrument where every ring is a reading. From the outside in: the day with its events,
 * today's tasks, the three helpers, and the voice. Used large on Home, small in the rail, and inside the desktop ring.
 */
function makeCore(canvas) {
  const g = canvas.getContext("2d");
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const history = new Float32Array(48); // recent loudness, newest first
  let d = { state: "off", events: [], tasks: [], helpers: [] };
  let color = {};
  let loud = 0;
  let detail = 1; // 1 shows every ring, 0 only the voice and helpers
  let frame = 0;
  let last = 0;
  let moved = 0;

  const TAU = Math.PI * 2;
  const dayAngle = (ms) => {
    const t = new Date(ms);
    return ((t.getHours() + t.getMinutes() / 60) / 24) * TAU + Math.PI / 2; // midnight at the bottom, noon at the top
  };
  const arc = (r, a, b, width, style, alpha) => {
    if (alpha <= 0.01) return;
    g.globalAlpha = alpha;
    g.strokeStyle = style;
    g.lineWidth = width;
    g.beginPath();
    g.arc(0, 0, r, a, b);
    g.stroke();
  };

  function draw(now = performance.now()) {
    const w = canvas.clientWidth;
    if (!w || !color.accent) return;
    const scale = devicePixelRatio;
    if (canvas.width !== Math.round(w * scale)) canvas.width = canvas.height = Math.round(w * scale);
    g.setTransform(scale, 0, 0, scale, (w * scale) / 2, (w * scale) / 2);
    g.clearRect(-w, -w, w * 2, w * 2);
    const R = (w / 2) * (0.96 - 0.12 * detail);
    const px = Math.max(1, w / 420);
    const active = d.state === "hearing" || d.state === "listening";

    if (detail > 0.01) {
      const at = dayAngle(Date.now());
      const dawn = Math.PI / 2;
      for (let i = 0; i < 96; i++) {
        const a = dawn + (i / 96) * TAU;
        const hour = i % 4 === 0;
        const long = i % 24 === 0 ? 11 : hour ? 7 : 4;
        g.globalAlpha = (a <= at ? 0.95 : 0.3) * detail;
        g.strokeStyle = color.accent;
        g.lineWidth = hour ? 1.5 * px : px;
        g.beginPath();
        g.moveTo(Math.cos(a) * R, Math.sin(a) * R);
        g.lineTo(Math.cos(a) * (R - long * px), Math.sin(a) * (R - long * px));
        g.stroke();
      }
      for (const e of d.events) arc(R - 17 * px, dayAngle(e.start), Math.max(dayAngle(e.start) + 0.05, dayAngle(Math.min(e.end, new Date(e.start).setHours(23, 59)))), 4 * px, color.second, 0.95 * detail);
      g.globalAlpha = detail;
      g.fillStyle = color.text;
      g.beginPath();
      for (const [r, turn] of [[R - 1, 0], [R + 9 * px, -0.03], [R + 9 * px, 0.03]]) g.lineTo(Math.cos(at + turn) * r, Math.sin(at + turn) * r);
      g.fill();

      const n = Math.min(d.tasks.length, 40);
      const gap = n > 1 ? 0.05 : 0;
      if (!n) arc(R * 0.83, 0, TAU, px, color.accent, 0.25 * detail);
      for (let i = 0; i < n; i++) {
        const t = d.tasks[i];
        const a = -Math.PI / 2 + (i / n) * TAU + gap / 2;
        arc(R * 0.83, a, a + TAU / n - gap, (t.done ? 7 : 3) * px, t.late ? color.second : color.accent, (t.done || t.late ? 0.9 : 0.42) * detail);
      }
    }

    const inner = 0.72 + (1 - detail) * 0.22;
    const spin = still.matches ? 0 : now / 1000;
    d.helpers.forEach((state, i) => {
      const a = -Math.PI / 2 + (i / d.helpers.length) * TAU + 0.08;
      const b = a + TAU / d.helpers.length - 0.16;
      arc(R * inner, a, b, 2 * px, state === "trouble" ? color.second : color.accent, state === "trouble" ? 0.9 : 0.24);
      if (state === "running") {
        const p = a + ((spin * 0.5 + i * 0.3) % 1) * (b - a - 0.4);
        arc(R * inner, p, p + 0.4, 4 * px, color.text, 0.95);
      }
    });

    // The voice: each stroke is a moment of real loudness, newest at the top, running down both sides.
    const base = R * (0.5 + (1 - detail) * 0.16);
    const reach = R * 0.17;
    const warm = d.state === "speaking";
    const thinking = d.state === "thinking" || d.busy;
    const strokes = w < 130 ? 48 : 96;
    for (let i = 0; i < strokes; i++) {
      const from = Math.min(i, strokes - i) / (strokes / 2); // 0 at the top, 1 at the bottom
      const a = -Math.PI / 2 + (i / strokes) * TAU;
      let len = Math.max(2 * px, history[Math.min(47, Math.floor(from * 47))] * reach);
      let alpha = d.state === "off" ? 0.22 : active || warm ? 0.95 : 0.45;
      if (thinking && !warm) {
        const chase = (((i / strokes - spin * 0.7) % 1) + 1) % 1;
        len += chase ** 5 * reach * 0.6;
        alpha = 0.25 + chase ** 3 * 0.75;
      }
      g.globalAlpha = alpha;
      g.strokeStyle = warm ? color.second : color.accent;
      g.lineWidth = Math.max(1, (base * TAU) / strokes / 2.6);
      g.beginPath();
      g.moveTo(Math.cos(a) * base, Math.sin(a) * base);
      g.lineTo(Math.cos(a) * (base + len), Math.sin(a) * (base + len));
      g.stroke();
    }
    g.globalAlpha = 1;
  }

  /** Moves only while there is something to show; a quiet core is drawn once and costs nothing. */
  function run(now) {
    frame = 0;
    const lively = ["listening", "hearing", "thinking", "speaking"].includes(d.state) || d.busy || d.helpers.includes("running");
    if (now - last > 32) {
      last = now;
      loud *= 0.82;
      history.copyWithin(1, 0, 47);
      history[0] = loud;
      moved = Math.max(...history);
      draw(now);
    }
    if (!document.hidden && (lively || moved > 0.01)) frame = requestAnimationFrame(run);
  }
  const wake = () => {
    draw();
    frame ||= requestAnimationFrame(run);
  };
  document.addEventListener("visibilitychange", wake);

  return {
    set(next) {
      Object.assign(d, next);
      wake();
    },
    level(n) {
      loud = Math.max(loud, Math.min(1, n));
      frame ||= requestAnimationFrame(run);
    },
    detail(n) {
      detail = n;
      draw();
    },
    dress() {
      const css = getComputedStyle(document.documentElement);
      color = Object.fromEntries(["accent", "second", "text"].map((k) => [k, css.getPropertyValue(`--${k}`).trim()]));
      draw();
    },
    draw,
  };
}

/** Puts the person's own colors over the theme's, and takes off any that are gone. */
const COLORS = ["--accent", "--glow", "--on-accent", "--second", "--bg", "--panel"];
function wear(vars) {
  for (const k of COLORS) vars[k] ? document.documentElement.style.setProperty(k, vars[k]) : document.documentElement.style.removeProperty(k);
}

/** What the core shows, read from the app's state. */
function coreData(S) {
  const pad = (n) => String(n).padStart(2, "0");
  const now = new Date();
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  return {
    state: S.voice.state,
    busy: S.mainBusy,
    events: S.events.filter((e) => e.day === today && !e.allDay),
    tasks: S.tasks.filter((t) => !t.done || t.doneAt >= midnight).map((t) => ({ done: t.done, late: !t.done && !!t.due && t.due < today })).sort((a, b) => b.done - a.done || b.late - a.late),
    helpers: ["research", "ideas", "money"].map((id) => {
      const jobs = S.jobs.filter((j) => j.agent === id);
      if (jobs.some((j) => j.status === "running" || j.status === "queued")) return "running";
      return ["failed", "paused"].includes(jobs.at(-1)?.status) ? "trouble" : "";
    }),
  };
}
const VOICE_WORDS = { off: "Voice is off", waiting: "Standing by", listening: "Listening", hearing: "Listening", thinking: "Working on it", speaking: "Speaking" };
