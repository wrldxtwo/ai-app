import fs from "node:fs";
import path from "node:path";

/** Small JSON document store. Writes are batched and atomic (temp file, then rename). */
export class Store {
  constructor(dir) {
    this.dir = dir;
    this.pending = new Map();
    this.timer = null;
    fs.mkdirSync(dir, { recursive: true });
  }

  file(name) {
    return path.join(this.dir, `${name}.json`);
  }

  load(name, fallback) {
    const file = this.file(name);
    let raw;
    try {
      raw = fs.readFileSync(file, "utf8");
    } catch (err) {
      if (err.code === "ENOENT") return fallback;
      throw err;
    }
    try {
      return JSON.parse(raw);
    } catch {
      // Keep the unreadable file so nothing is lost, and start fresh.
      fs.renameSync(file, `${file}.damaged-${Date.now()}`);
      return fallback;
    }
  }

  save(name, value) {
    this.pending.set(name, value);
    this.timer ??= setTimeout(() => this.flush(), 250);
  }

  flush() {
    clearTimeout(this.timer);
    this.timer = null;
    for (const [name, value] of this.pending) {
      const tmp = `${this.file(name)}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(value));
      fs.renameSync(tmp, this.file(name));
    }
    this.pending.clear();
  }

  remove(name) {
    this.pending.delete(name);
    fs.rmSync(this.file(name), { force: true });
  }
}
