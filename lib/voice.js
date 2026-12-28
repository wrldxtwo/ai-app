import { forSpeech } from "./speech-text.js";

export const NAMES = {
  jarvis: ["jarvis", "jervis", "jarvus", "jarves", "javis", "jarvas", "jarviss", "jar vis", "charvis", "jarvis's"],
  homebase: ["homebase", "home base", "home bass"],
  computer: ["computer"],
};
const ATTENTION = 8000; // how long it keeps listening after being called
const STOP = /^(stop|stop talking|quiet|be quiet|shut up|enough|cancel|never ?mind|that's enough|okay stop|ok stop)$/;

export const tidy = (s) => s.toLowerCase().replace(/[’`]/g, "'").replace(/[.,!?;:"]+/g, " ").replace(/\s+/g, " ").trim();

/** Finds the wake word at the start ("Hey Jarvis, ...") or the end ("..., Jarvis"). Returns what was asked, or null. */
export function called(text, name) {
  const any = `(?:${NAMES[name].join("|")})`;
  const start = text.match(new RegExp(`^\\W*(?:(?:hey|hi|hello|ok|okay|yo|alright)\\W+)?${any}\\b(?!')\\W*`, "i"));
  if (start) return { rest: text.slice(start[0].length).trim(), at: "start" };
  const end = text.match(new RegExp(`\\W+${any}\\W*$`, "i"));
  if (end) return { rest: text.slice(0, end.index).trim(), at: "end" };
  return null;
}

/** Decides what to do with each thing heard, and queues what to say back. Has no Electron or audio code. */
export class Voice {
  /**
   * @param {{worker: (msg: any) => void, play: (audio: any) => void, hush: () => void, run: (text: string) => Promise<any>,
   *   knows: (text: string) => boolean, cancel?: () => void, voiceFor: (lang: string) => {dir: string, model: string}, onChange: () => void, now?: () => number}} deps
   */
  constructor(deps) {
    this.d = deps;
    this.now = deps.now ?? Date.now;
    this.name = "jarvis";
    this.on = false;
    this.state = "off"; // off, waiting, listening, hearing, thinking, speaking
    this.heard = "";
    this.until = 0;
    this.mine = false; // the speech going on now began while Homebase was paying attention
    this.playing = new Set();
    this.ask = false;
    this.waiting = false; // the main agent is working on an answer
    this.held = null; // what was said so far while the talk key is down
    this.n = 0;
    this.timer = null;
  }

  set(state) {
    this.state = state;
    this.d.onChange();
  }
  settle() {
    clearTimeout(this.timer);
    if (!this.on) return this.set("off");
    const wait = this.until - this.now();
    if (wait <= 0) return this.set("waiting");
    this.set("listening");
    this.timer = setTimeout(() => this.state === "listening" && this.settle(), wait + 20);
    this.timer.unref?.();
  }

  start(name) {
    this.name = NAMES[name] ? name : "jarvis";
    this.on = true;
    this.settle();
  }
  stop() {
    this.on = false;
    this.until = 0;
    this.mine = false;
    this.held = null;
    this.hush();
  }

  /** Listens for the next few seconds without the wake word. */
  attend() {
    if (!this.on) return;
    this.hush();
    this.until = this.now() + ATTENTION;
    this.settle();
  }

  /** The talk key went down: everything said until it comes up is for Homebase. */
  hold() {
    if (!this.on) return;
    this.hush();
    clearTimeout(this.timer);
    this.held = [];
    this.set("listening");
  }
  /** The key came up. After a quick tap it keeps listening, as after its name. Otherwise it answers once the last words are in. */
  release(held) {
    if (!this.held) return;
    if (held) return this.d.worker({ type: "flush", source: "mic" });
    const said = this.held.join(" ");
    this.held = null;
    if (said) return this.act(said);
    this.mine = true;
    this.until = this.now() + ATTENTION;
    this.settle();
  }
  flushed() {
    if (!this.held) return;
    const said = this.held.join(" ");
    this.held = null;
    if (/[\p{L}\p{N}]/u.test(said)) return this.act(said);
    this.settle();
  }

  speech(on) {
    if (this.held) return this.set(on ? "hearing" : "listening");
    if (!this.on || this.state === "speaking" || this.state === "thinking") return;
    if (on) {
      this.mine = this.now() < this.until;
      if (this.mine) this.set("hearing");
    } else if (this.state === "hearing") this.settle();
  }

  async hear(text) {
    if (!this.on || !text) return;
    const call = called(text, this.name);
    if (this.held) return void this.held.push(call ? call.rest : text);
    const mine = this.mine;
    this.mine = false;
    if (this.state === "speaking" || this.state === "thinking") {
      // While it talks, only its name or a plain "stop" gets through, so it can't answer itself.
      if (STOP.test(tidy(call ? call.rest : text))) {
        if (this.state === "thinking") this.d.cancel?.();
        return this.hush();
      }
      if (this.state === "thinking" || call?.at !== "start") return;
      this.hush();
    }
    if (!call && !mine) return; // not meant for Homebase: forgotten here
    let rest = text;
    if (call) {
      if (call.at === "end" && !mine && !this.d.knows(call.rest)) return;
      rest = call.rest;
    }
    if (!/[\p{L}\p{N}]/u.test(rest)) {
      this.until = this.now() + ATTENTION;
      return this.settle();
    }
    if (STOP.test(tidy(rest))) {
      this.until = 0;
      return this.settle();
    }
    return this.act(rest);
  }

  async act(rest) {
    this.until = 0;
    this.heard = rest;
    this.set("thinking");
    let answer;
    try {
      answer = await this.d.run(rest);
    } catch (err) {
      answer = { say: err.message };
    }
    if (!this.on || this.state !== "thinking") return;
    if (answer?.wait) {
      this.waiting = true;
      return;
    }
    this.say(answer?.say ?? "", { ask: !!answer?.ask });
  }

  /** @param {string | {lang: string, text: string, speed?: number}[]} what */
  say(what, { ask = false } = {}) {
    const parts = typeof what === "string" ? forSpeech(what) : what;
    this.ask = ask;
    this.waiting = false;
    if (!parts.length) return this.finish();
    for (const p of parts) {
      const id = ++this.n;
      let v;
      try {
        v = this.d.voiceFor(p.lang);
      } catch {
        continue; // that voice isn't downloaded; the words are on screen
      }
      this.playing.add(id);
      this.d.worker({ type: "say", id, text: p.text, speed: p.speed ?? 1, ...v });
    }
    if (this.playing.size) this.set("speaking");
    else this.finish();
  }

  audio(msg) {
    if (this.playing.has(msg.id)) this.d.play(msg);
  }
  /** One piece finished playing, or could not be made. */
  played(id) {
    if (this.playing.delete(id) && !this.playing.size) this.finish();
  }
  finish() {
    this.waiting = false;
    if (this.ask) this.until = this.now() + ATTENTION;
    this.ask = false;
    this.settle();
  }
  hush() {
    this.playing.clear();
    this.waiting = false;
    this.ask = false;
    this.d.hush();
    this.settle();
  }

  view() {
    return { on: this.on, state: this.state, heard: this.heard, name: this.name };
  }
}
