import crypto from "node:crypto";

/** Written steps the main agent follows when asked. The person adds them by saying "make me a skill that...", or in Settings. */
const STARTERS = [
  { name: "Morning brief", when: "The person wants to start the day or asks for the full brief",
    text: "1. Read today's tasks, and the calendar and inbox if that is allowed.\n2. Say what is fixed today, with times.\n3. Name the one task to do first and why, then up to two more.\n4. Mention emails that need an answer today. Skip newsletters.\n5. Keep it under 120 words." },
  { name: "Post a video", when: "The person has a finished video to put online",
    text: "1. Ask which video it is, if that isn't clear, and what happens in it.\n2. Write one title for YouTube under 60 characters, and a two-sentence description.\n3. Write one caption each for Instagram and TikTok, with a first line that makes people stop, and three to five fitting hashtags.\n4. Save all of it as a page called Post, with the video's name.\n5. Say plainly that you can't post it, and add a task to post it today." },
];

export class Skills {
  /** @param {{settings: () => any, changed: () => void}} deps */
  constructor(deps) {
    this.d = deps;
  }
  list() {
    return (this.d.settings().skills ??= STARTERS.map((s) => ({ id: id(), ...s })));
  }
  get(skillId) {
    const s = this.list().find((x) => x.id === skillId);
    if (!s) throw new Error("There is no such skill.");
    return s;
  }
  save({ id: skillId, name, when, text }) {
    const s = skillId ? this.get(skillId) : { id: id(), name: "", when: "", text: "" };
    if (name !== undefined) s.name = String(name).trim().slice(0, 40);
    if (when !== undefined) s.when = String(when).trim().slice(0, 200);
    if (text !== undefined) s.text = String(text).trim().slice(0, 8000);
    if (!s.name || !s.text) throw new Error("A skill needs a name and steps.");
    if (this.list().some((x) => x.id !== s.id && x.name.toLowerCase() === s.name.toLowerCase())) throw new Error(`There is already a skill called ${s.name}.`);
    if (!skillId) {
      if (this.list().length >= 40) throw new Error("There is room for 40 skills. Delete one first.");
      this.list().push(s);
    }
    this.d.changed();
    return s;
  }
  remove(skillId) {
    this.get(skillId);
    this.d.settings().skills = this.list().filter((s) => s.id !== skillId);
    this.d.changed();
  }
  /** One line for each, so the main agent knows what there is. */
  index() {
    const all = this.list();
    return all.length ? `Skills: ${all.map((s) => `${s.name} (${s.id}): ${s.when || "when asked by name"}`).join("; ")}` : "";
  }
}
const id = () => `skill-${crypto.randomBytes(3).toString("hex")}`;
