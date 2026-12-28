"use strict";
/**
 * The round display on Home, around the hologram. Every ring is a reading, from the outside in: the hours of the day,
 * today's tasks, the time left until the next event, and the voice.
 */
function makeRings(canvas) {
  const g = canvas.getContext("2d");
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const TAU = Math.PI * 2;
  const TOP = -Math.PI / 2;
  const heard = new Float32Array(32); // recent loudness, newest first
  let d = { tasks: [], left: 0, working: false };
  let at = { grow: 0, left: 0 }; // where the moving parts are now
  let color = null;
  let loud = 0;
  let last = 0;
  let frame = 0;

  const arc = (r, a, b, width, style, alpha) => {
    if (b - a < 0.001) return;
    g.globalAlpha = alpha;
    g.strokeStyle = style;
    g.lineWidth = width;
    g.beginPath();
    g.arc(0, 0, r, a, b);
    g.stroke();
  };
  function draw(now = performance.now()) {
    const w = canvas.clientWidth;
    if (!w || !color) return;
    const scale = Math.min(devicePixelRatio, 2);
    if (canvas.width !== Math.round(w * scale)) canvas.width = canvas.height = Math.round(w * scale);
    g.setTransform(scale, 0, 0, scale, (w * scale) / 2, (w * scale) / 2);
    g.clearRect(-w, -w, w * 2, w * 2);
    const R = w / 2 - 3;
    const px = Math.max(0.75, w / 280);
    const t = still.matches ? 0 : now / 1000;

    // The day: midnight at the bottom, noon at the top, lit up to now.
    const clock = new Date();
    const gone = (clock.getHours() + clock.getMinutes() / 60) / 24;
    for (let i = 0; i < 96; i++) {
      const a = Math.PI / 2 + (i / 96) * TAU;
      const long = i % 24 === 0 ? 8 : i % 4 === 0 ? 5 : 3;
      g.globalAlpha = i / 96 <= gone ? 0.8 : 0.28;
      g.strokeStyle = color.accent;
      g.lineWidth = px;
      g.beginPath();
      g.moveTo(Math.cos(a) * R, Math.sin(a) * R);
      g.lineTo(Math.cos(a) * (R - long * px), Math.sin(a) * (R - long * px));
      g.stroke();
    }

    // Today's tasks: one piece each, filled once done.
    const tasks = R - 17 * px;
    const n = Math.min(d.tasks.length, 40);
    if (!n) arc(tasks, 0, TAU, 1.5 * px, color.accent, 0.3);
    const gap = n > 1 ? Math.min(0.06, TAU / n / 4) : 0;
    for (let i = 0; i < n; i++) {
      const a = TOP + (i / n) * TAU + gap / 2;
      const full = TAU / n - gap;
      arc(tasks, a, a + full, 7 * px, d.tasks[i] === "late" ? color.second : color.accent, 0.2);
      if (d.tasks[i] === "done") arc(tasks, a, a + full * Math.min(1, Math.max(0, at.grow * n - i)), 7 * px, color.accent, 1);
    }

    // The next event: the ring runs out as it gets closer.
    const next = R - 29 * px;
    arc(next, 0, TAU, 4 * px, color.second, 0.16);
    const end = TOP + at.left * TAU;
    arc(next, TOP, end, 4 * px, color.second, 0.95);
    if (at.left > 0.02) {
      const p = TOP + ((t / 7) % 1) * at.left * TAU;
      if (!still.matches) arc(next, p, Math.min(end, p + 0.16), 4 * px, color.text, 0.7);
      g.globalAlpha = 1;
      g.fillStyle = color.text;
      g.beginPath();
      g.arc(Math.cos(end) * next, Math.sin(end) * next, 4 * px, 0, TAU);
      g.fill();
    }

    // The voice: newest at the top, running down both sides. A light chases round while something is being worked on.
    const base = R - 40 * px;
    for (let i = 0; i < 72; i++) {
      const side = Math.min(i, 72 - i) / 36;
      const a = TOP + (i / 72) * TAU;
      const chase = d.working && !still.matches ? ((((i / 72 - t * 0.6) % 1) + 1) % 1) ** 5 : 0;
      const power = Math.max(heard[Math.min(31, Math.floor(side * 31))], chase * 0.7);
      g.globalAlpha = 0.22 + 0.7 * power;
      g.strokeStyle = color.accent;
      g.lineWidth = 1.4 * px;
      g.beginPath();
      g.moveTo(Math.cos(a) * base, Math.sin(a) * base);
      g.lineTo(Math.cos(a) * (base - (2 + 9 * power) * px), Math.sin(a) * (base - (2 + 9 * power) * px));
      g.stroke();
    }
    g.globalAlpha = 1;
  }
  function run(now) {
    frame = 0;
    if (!canvas.isConnected || document.hidden) return;
    if (now - last > 32) {
      const step = still.matches ? 1 : 1 - Math.exp(-Math.min(0.1, (now - last) / 1000) * 3.5);
      last = now;
      at.grow += (1 - at.grow) * step;
      at.left += (d.left - at.left) * step;
      heard.copyWithin(1, 0, 31);
      heard[0] = loud *= 0.8;
      draw(now);
    }
    // With reduced motion there is nothing to keep moving, only changes to show.
    if (!still.matches) frame = requestAnimationFrame(run);
  }
  const wake = () => (frame ||= requestAnimationFrame(run));
  document.addEventListener("visibilitychange", wake);
  return {
    set(next) { d = next; wake(); },
    level(v) { loud = Math.max(loud, Math.min(1, v)); },
    /** Fills the rings again from empty. */
    appear() { at = { grow: 0, left: 0 }; wake(); },
    dress() {
      const css = getComputedStyle(document.documentElement);
      color = Object.fromEntries(["accent", "second", "text"].map((k) => [k, css.getPropertyValue(`--${k}`).trim()]));
      wake();
    },
    wake,
  };
}
