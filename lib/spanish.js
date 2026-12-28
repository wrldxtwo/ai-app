import { z } from "zod";
import { BUILT_IN } from "./spanish-words.js";

export { BUILT_IN };
export const BATCH = 5;

const Generated = z.object({
  words: z.array(z.object({ es: z.string(), en: z.string(), example: z.string(), exampleEn: z.string() })),
});

/** Gives a few new words every couple of hours. Works offline until the built-in list runs out. */
export class SpanishBot {
  /** @param {{store: any, onChange: () => void, onNew?: (words: any[]) => void, generate?: (known: string[]) => Promise<any[]>}} deps */
  constructor({ store, onChange, onNew = () => {}, generate }) {
    this.store = store;
    this.onChange = onChange;
    this.onNew = onNew;
    this.generate = generate;
    this.state = { hours: 2, on: true, last: 0, words: [], ...store.load("spanish", {}) };
    this.busy = false;
  }

  changed() {
    this.store.save("spanish", this.state);
    this.onChange();
  }

  view() {
    return { ...this.state, busy: this.busy, next: this.state.on ? this.state.last + this.state.hours * 3600e3 : null };
  }

  async tick(now = Date.now()) {
    if (this.state.on && now - this.state.last >= this.state.hours * 3600e3) await this.more(now);
  }

  async more(now = Date.now()) {
    if (this.busy) return;
    this.busy = true;
    try {
      const known = new Set(this.state.words.map((w) => w.es.toLowerCase()));
      let fresh = BUILT_IN.filter((w) => !known.has(w.es.toLowerCase())).slice(0, BATCH);
      if (!fresh.length && this.generate)
        fresh = (await this.generate([...known])).filter((w) => !known.has(w.es.toLowerCase())).slice(0, BATCH);
      this.state.last = now;
      if (fresh.length) {
        const added = fresh.map((w) => ({ ...w, at: now, known: false }));
        this.state.words.unshift(...added);
        this.onNew(added);
      }
    } catch {
      this.state.last = now; // try again at the next turn, not every minute
    } finally {
      this.busy = false;
      this.changed();
    }
  }

  setKnown(es, known) {
    const w = this.state.words.find((x) => x.es === es);
    if (w) w.known = known;
    this.changed();
  }

  configure({ hours, on }) {
    if ([1, 2, 3, 4, 6].includes(hours)) this.state.hours = hours;
    if (typeof on === "boolean") this.state.on = on;
    this.changed();
  }
}

const wanted = (known) => `Give ${BATCH + 3} useful everyday Spanish words or phrases for an English speaker who already knows the ones listed below. Go slightly beyond their level, use Latin American Spanish, and include nouns with their article. For each give the Spanish, a short English meaning, a natural example sentence in Spanish, and its English translation. Do not repeat any of these:\n${known.join("\n")}`;

export async function generateWords(client, model, known) {
  if (client.once) {
    const { $schema: _drop, ...schema } = z.toJSONSchema(Generated);
    return Generated.parse(await client.once({ model, system: "You teach Spanish.", schema, content: [{ type: "text", text: wanted(known) }] })).words;
  }
  const { zodOutputFormat } = await import("@anthropic-ai/sdk/helpers/zod");
  const res = await client.messages.parse({
    model,
    max_tokens: 16000,
    output_config: { effort: "low", format: zodOutputFormat(Generated) },
    messages: [
      {
        role: "user",
        content: wanted(known),
      },
    ],
  });
  if (res.stop_reason !== "end_turn" || !res.parsed_output) throw new Error("No words came back.");
  return res.parsed_output.words;
}
