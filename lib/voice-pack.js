/** The voices and speech recognizer. They run on this computer, so nothing said near it is sent anywhere. */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const FROM = "https://github.com/k2-fsa/sherpa-onnx/releases/download/";
const voice = (id, lang, name, size, sum) => ({ id, lang, name, size, sum, model: `${id}.onnx`, url: `${FROM}tts-models/vits-piper-${id}-int8.tar.bz2` });

export const VOICES = [
  voice("es_MX-claude-high", "es", "Mexico, lighter voice", 21216685, "0f9fc9c07d2e17bdc0f5f33a657addae92085da85704cb86a861e59d32f3bbfa"),
  voice("es_MX-ald-medium", "es", "Mexico, deeper voice", 21283187, "447e82d080719409db08e54a4b6eec2e4b6ba850b98dcaf09d3fc67bf30ff692"),
  voice("es_AR-daniela-high", "es", "Argentina", 35069782, "7218f0a119e4c16533ac187f71ab3019f2092f1594e43fef8392ae1f5b64abab"),
  voice("es_ES-davefx-medium", "es", "Spain", 21171632, "8bb8ac1cefb727caec9bd9c6c3185c673c8b42c53bd29bb25d5a7715dac37125"),
  voice("en_GB-alan-medium", "en", "Homebase, British", 21103831, "f0b2526c9600657141ccbbe412f6159dceedab5bab4ba4e8857d9443acb50de4"),
];
const EARS = [
  { id: "listen", size: 111266225, sum: "43232c1d13013d37317163baec3135bd771a186a4356f28c889bab453bb0e891", model: "encoder_model.ort", url: `${FROM}asr-models/sherpa-onnx-moonshine-base-en-quantized-2026-02-27.tar.bz2` },
  { id: "vad", size: 643854, sum: "9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6", model: "silero_vad.onnx", url: `${FROM}asr-models/silero_vad.onnx` },
];
const PARTS = [...VOICES, ...EARS];
export const DEFAULT_SPANISH = VOICES[0].id;
export const ENGLISH = "en_GB-alan-medium";
/** Everything needed to talk to Homebase and hear it answer. */
export const TALK = ["vad", "listen", ENGLISH];

export class VoicePack {
  /** @param {{dir: string, onChange?: () => void, unpack: (file: string, dir: string) => Promise<void>, fetchFn?: typeof fetch, parts?: any[]}} deps */
  constructor({ dir, onChange = () => {}, unpack, fetchFn = fetch, parts = PARTS }) {
    Object.assign(this, { dir, onChange, unpack, fetchFn, parts });
    this.progress = null; // { done, total } in bytes while something is downloading
    this.busy = new Map(); // part id -> promise
  }

  folder(id) {
    return path.join(this.dir, id);
  }
  has(id) {
    return fs.existsSync(path.join(this.folder(id), "ready"));
  }
  missing(ids) {
    return ids.filter((id) => !this.has(id));
  }
  size(ids) {
    return this.missing(ids).reduce((sum, id) => sum + this.part(id).size, 0);
  }
  part(id) {
    const p = this.parts.find((x) => x.id === id);
    if (!p) throw new Error("There is no such voice.");
    return p;
  }

  /** Downloads whatever is not here yet. Parts already on their way are waited for, not fetched twice. */
  async ensure(ids) {
    const fresh = this.missing(ids).filter((id) => !this.busy.has(id));
    this.progress ??= fresh.length ? { done: 0, total: 0 } : null;
    for (const id of fresh) {
      this.progress.total += this.part(id).size;
      this.busy.set(id, this.get(this.part(id)).finally(() => this.busy.delete(id)));
    }
    this.onChange();
    const results = await Promise.allSettled(ids.map((id) => this.busy.get(id)));
    if (!this.busy.size) this.progress = null;
    this.onChange();
    const failed = results.find((r) => r.status === "rejected");
    if (failed) throw new Error(`The voice could not be downloaded. ${failed.reason.message}`);
  }

  async get(part) {
    const temp = path.join(this.dir, `${part.id}.part`);
    const folder = this.folder(part.id);
    fs.mkdirSync(this.dir, { recursive: true });
    try {
      let res;
      try {
        res = await this.fetchFn(part.url);
      } catch {
        throw new Error("Check your internet connection and try again.");
      }
      if (!res.ok) throw new Error(`The download page answered with ${res.status}.`);
      const hash = crypto.createHash("sha256");
      const file = await fs.promises.open(temp, "w");
      let shown = 0;
      try {
        for await (const chunk of res.body) {
          hash.update(chunk);
          await file.write(chunk);
          this.progress.done += chunk.length;
          if (Date.now() - shown > 250) {
            shown = Date.now();
            this.onChange();
          }
        }
      } finally {
        await file.close();
      }
      if (hash.digest("hex") !== part.sum) throw new Error("It arrived damaged. Try again.");
      fs.rmSync(folder, { recursive: true, force: true });
      fs.mkdirSync(folder, { recursive: true });
      if (part.url.endsWith(".tar.bz2")) await this.unpack(temp, folder);
      else fs.copyFileSync(temp, path.join(folder, part.model));
      if (!fs.existsSync(path.join(folder, part.model))) throw new Error("It could not be unpacked. Try again.");
      fs.writeFileSync(path.join(folder, "ready"), "");
    } finally {
      fs.rmSync(temp, { force: true });
    }
  }
}
