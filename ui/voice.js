"use strict";
// The voice line at the top of the panel, and the core that shows it. Loaded before app.js, whose helpers it uses.

const capital = (s) => s[0].toUpperCase() + s.slice(1);
const megabytes = (n) => `${Math.round(n / 1e6)} MB`;

function drawVoice() {
  const v = S.voice;
  const el = document.getElementById("voice");
  const getting = v.progress?.total > 0;
  const words = S.senses.using ? (S.senses.using === "screen" ? "Looking at your screen" : "Using the camera") : getting ? `Downloading the voice, ${Math.round((100 * v.progress.done) / v.progress.total)}%`
    : v.starting ? "Starting the voice"
      : v.state === "waiting" ? `Say “${capital(v.name)}”`
        : v.state === "thinking" ? `“${v.heard}”`
          : v.state === "listening" ? "Go ahead, I'm listening"
            : v.state === "off" ? "Turn on voice" : VOICE_WORDS[v.state];
  const [does, act] = v.state === "speaking" ? ["Stop talking", () => call("voiceHush")]
    : v.on ? [`Talk now (${v.keys})`, () => call("voiceTalk")]
      : ["Turn on voice", () => go("settings")];
  el.className = v.state;
  if (el.dataset.does !== does) {
    el.dataset.does = does;
    el.replaceChildren(h("button", { type: "button", title: does, "aria-label": does, onclick: act }, icon("mic", 18)), h("span", { class: "words" }), h("progress", { "aria-label": "Download progress" }), h("button", { type: "button", class: "ear", title: "Hearing what your computer plays. Click to stop.", "aria-label": "Stop listening to the computer's sound", onclick: () => call("sensesSet", { sound: false }) }, icon("ear", 18)));
  }
  el.querySelector(".ear").hidden = !S.senses.hearing;
  el.querySelector(".words").textContent = words;
  const bar = el.querySelector("progress");
  bar.hidden = !getting;
  if (getting) Object.assign(bar, { max: v.progress.total, value: v.progress.done });
}

/** The core is one object. It sits in the middle of Home, and glides to the foot of the rail on every other tab. */
const $core = document.getElementById("core");
const core = makeCore($core);
/** One hologram for the whole session. Null when this computer can't draw it, and then the clock takes its place. */
const $holo = document.createElement("canvas");
$holo.className = "holo";
$holo.setAttribute("aria-hidden", "true");
const hologram = makeHologram($holo);
let coreAt = null;
let gliding = 0;

function coreGoal() {
  const beam = document.querySelector(".home .around .holo")?.getBoundingClientRect();
  if (beam) {
    // Laid flat under the hologram, with the beam rising from its middle.
    const width = Math.min(beam.width * 0.8, beam.height * 0.9);
    return { x: beam.x + (beam.width - width) / 2, y: beam.y + beam.height * 0.968 - width / 2, width, full: 1, tilt: 74 };
  }
  const slot = document.querySelector(".home .around")?.getBoundingClientRect();
  if (slot) {
    const width = Math.min(slot.width, slot.height);
    return { x: slot.x + (slot.width - width) / 2, y: slot.y + (slot.height - width) / 2, width, full: 1, tilt: 0 };
  }
  const rail = document.getElementById("nav").getBoundingClientRect();
  const width = rail.width > 100 ? 124 : 0; // a narrow rail has no room for it; the voice line still shows the state
  return { x: rail.x + (rail.width - width) / 2 + 3, y: rail.bottom - width - 30, width, full: 0, tilt: 0 };
}
function setCore(b) {
  coreAt = b;
  Object.assign($core.style, { width: `${b.width}px`, height: `${b.width}px`, transform: `translate(${b.x}px, ${b.y}px) perspective(900px) rotateX(${b.tilt}deg)` });
  core.detail(b.full);
}
function placeCore(glide = false) {
  cancelAnimationFrame(gliding);
  const to = coreGoal();
  if (!glide || !coreAt || matchMedia("(prefers-reduced-motion: reduce)").matches) return setCore(to);
  const from = coreAt;
  const began = performance.now();
  const step = (now) => {
    const t = Math.max(0, Math.min(1, (now - began) / 520));
    const e = 1 - (1 - t) ** 4;
    setCore(Object.fromEntries(["x", "y", "width", "full", "tilt"].map((k) => [k, from[k] + (to[k] - from[k]) * e])));
    if (t < 1) gliding = requestAnimationFrame(step);
  };
  gliding = requestAnimationFrame(step);
}

/** Speech changes many times a minute, so it redraws only the parts that show it. */
function drawSpeech() {
  drawVoice();
  core.set(coreData(S));
  hologram?.set(S.senses.using ? "thinking" : S.voice.state === "waiting" && S.mainBusy ? "thinking" : S.voice.state);
  const word = document.querySelector(".home .middle span");
  if (word) word.textContent = S.voice.on ? VOICE_WORDS[S.voice.state] : "";
}
const withoutSpeech = (s) => JSON.stringify({ ...s, senses: { ...s.senses, using: 0 }, voice: { ...s.voice, state: 0, heard: 0, progress: 0 } });
