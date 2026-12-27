import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { Readable } from "node:stream";

const TYPES = {
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".mov": "video/mp4",
  ".webm": "video/webm",
  ".mkv": "video/x-matroska",
  ".avi": "video/x-msvideo",
  ".wmv": "video/x-ms-wmv",
};
const MAX_DEPTH = 6;
const MAX_FILES = 3000;

/** Finds videos in the chosen folders. The UI only ever sees ids, never decides which path is read. */
export class VideoLibrary {
  constructor() {
    this.byId = new Map();
  }

  async scan(folders) {
    const found = new Map();
    const walk = async (dir, depth) => {
      if (depth > MAX_DEPTH || found.size >= MAX_FILES) return;
      let entries;
      try {
        entries = await fs.promises.readdir(dir, { withFileTypes: true });
      } catch {
        return; // unreadable or missing folder
      }
      for (const e of entries) {
        if (found.size >= MAX_FILES) return;
        const full = path.join(dir, e.name);
        if (e.isDirectory()) await walk(full, depth + 1);
        else if (e.isFile() && TYPES[path.extname(e.name).toLowerCase()]) {
          try {
            const s = await fs.promises.stat(full);
            const id = crypto.createHash("sha1").update(full).digest("hex").slice(0, 16);
            found.set(id, {
              id,
              path: full,
              name: path.basename(e.name, path.extname(e.name)),
              folder: path.basename(dir),
              size: s.size,
              modified: s.mtimeMs,
            });
          } catch {
            // removed while scanning
          }
        }
      }
    };
    for (const f of folders) await walk(f, 0);
    this.byId = found;
    return this.list();
  }

  list() {
    return [...this.byId.values()]
      .sort((a, b) => b.modified - a.modified)
      .map(({ path: _path, ...rest }) => rest);
  }

  pathOf(id) {
    return this.byId.get(id)?.path;
  }

  /** Serves media://video/<id>, with byte ranges so seeking works. */
  async respond(request) {
    const file = this.pathOf(new URL(request.url).pathname.slice(1));
    if (!file) return new Response("Not found", { status: 404 });
    let size;
    try {
      size = (await fs.promises.stat(file)).size;
    } catch {
      return new Response("Not found", { status: 404 });
    }
    const headers = {
      "Content-Type": TYPES[path.extname(file).toLowerCase()],
      "Accept-Ranges": "bytes",
    };
    const m = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("range") ?? "");
    let start = 0;
    let end = size - 1;
    let status = 200;
    if (m && (m[1] || m[2])) {
      if (m[1]) {
        start = Number(m[1]);
        if (m[2]) end = Math.min(Number(m[2]), size - 1);
      } else {
        start = Math.max(0, size - Number(m[2]));
      }
      if (start > end) {
        return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
      }
      status = 206;
      headers["Content-Range"] = `bytes ${start}-${end}/${size}`;
    }
    headers["Content-Length"] = String(Math.max(0, end - start + 1));
    if (size === 0) return new Response(null, { status: 200, headers });
    const stream = fs.createReadStream(file, { start, end });
    return new Response(/** @type {any} */ (Readable.toWeb(stream)), { status, headers });
  }
}
