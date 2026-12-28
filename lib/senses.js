const KEEP = 15 * 60e3; // how long words from the computer's sound are remembered, in memory only
const KINDS = ["screen", "camera", "sound"];

/**
 * What Homebase may look at and listen to besides the microphone. Everything starts turned off, nothing is written to disk,
 * and a picture is only taken when the main agent is answering something the person asked. Has no Electron code.
 */
export class Senses {
  /**
   * @param {{settings: () => any, changed: () => void, onChange: () => void, now?: () => number,
   *   screen: (o: {screen?: number, homebase?: boolean}) => Promise<{image: string, note: string}>, camera: () => Promise<{image: string, note: string}>}} deps
   */
  constructor(deps) {
    this.d = deps;
    this.now = deps.now ?? Date.now;
    this.using = null; // "screen" or "camera" while a picture is being taken
    this.hearing = false; // the computer's sound is open
    this.problem = null;
    this.lines = [];
  }

  allowed(kind) {
    return !!this.d.settings().senses?.[kind];
  }

  set(patch) {
    const now = { ...this.d.settings().senses };
    for (const k of KINDS) if (typeof patch[k] === "boolean") now[k] = patch[k];
    this.d.settings().senses = now;
    this.problem = null;
    if (!now.sound) this.lines = [];
    this.d.changed();
  }

  /** @returns {Promise<{image: string, note: string}>} a JPEG in base64, and what it shows */
  async look(kind, options = {}) {
    if (!this.allowed(kind)) throw new Error(`Looking ${kind === "screen" ? "at the screen" : "through the camera"} is off. The person can turn it on in Settings, under Eyes and ears.`);
    this.using = kind;
    this.d.onChange();
    try {
      return await (kind === "screen" ? this.d.screen(options) : this.d.camera());
    } finally {
      this.using = null;
      this.d.onChange();
    }
  }

  heard(text) {
    if (!this.allowed("sound") || !/[\p{L}\p{N}]/u.test(text)) return;
    this.lines = [...this.lines.filter((l) => l.at > this.now() - KEEP), { at: this.now(), text }];
  }

  recent(minutes) {
    if (!this.allowed("sound")) throw new Error("Listening to the computer's sound is off. The person can turn it on in Settings, under Eyes and ears.");
    const from = this.now() - minutes * 60e3;
    const lines = this.lines.filter((l) => l.at > from);
    return lines.length
      ? lines.map((l) => `${new Date(l.at).toTimeString().slice(0, 5)} ${l.text}`).join("\n")
      : "Nothing with words was playing in that time. Music without speech is not written down.";
  }

  view() {
    return { ...Object.fromEntries(KINDS.map((k) => [k, this.allowed(k)])), using: this.using, hearing: this.hearing, problem: this.problem };
  }
}
