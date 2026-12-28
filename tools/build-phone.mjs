// Puts the phone version together in dist/phone: its own files, plus the parts it shares with the desktop app.
// Videos go in phone/videos (not in Git): name.mp4 and name.jpg for each, and videos.json.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "dist/phone");
const from = (...p) => path.join(root, ...p);
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(from("phone"), out, { recursive: true });
for (const f of ["core.js", "hologram.js", "head-mesh.js", "rain.js", "icons.js", "theme.css", "saira.woff2"]) fs.copyFileSync(from("ui", f), path.join(out, f));
fs.writeFileSync(path.join(out, "spanish-words.js"), fs.readFileSync(from("lib/spanish-words.js"), "utf8").replace("export const", "const"));
const scene = fs.readFileSync(from("ui/scene.js"), "utf8");
for (const k of ["sharp", "soft"]) fs.writeFileSync(path.join(out, `scene-${k}.jpg`), Buffer.from(new RegExp(`${k}: "data:image/jpeg;base64,([^"]+)`).exec(scene)[1], "base64"));
console.log(`Phone version is in ${out}`);
