import fs from "node:fs";
import path from "node:path";

const MEDIA = /\.(mp4|mov|mxf|avi|mts|m2ts|braw|r3d|crm|insv|lrv|wav|jpe?g|png|heic|dng|cr[23]|nef|arw|raf|rw2|orf)$/i;

/** Drives that hold a DCIM folder, which is where cameras and phones keep what they record. */
export function findCards(roots = process.platform === "win32" ? [..."DEFGHIJKLMNOPQRSTUVWXYZ"].map((l) => `${l}:\\`) : []) {
  return roots.filter((r) => fs.existsSync(path.join(r, "DCIM")));
}

export function readCard(root) {
  const files = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, e.name);
      if (e.isDirectory()) walk(file);
      else if (e.isFile() && MEDIA.test(e.name) && !e.name.startsWith("._")) files.push({ file, size: fs.statSync(file).size });
    }
  };
  // Some cameras keep video outside DCIM.
  for (const top of ["DCIM", "PRIVATE", "CLIP"]) if (fs.existsSync(path.join(root, top))) walk(path.join(root, top));
  return { root, files, size: files.reduce((n, f) => n + f.size, 0) };
}

/** Copies a card into `folder`, keeping its subfolders. Never changes the card and never replaces a file. */
export async function copyCard(card, folder, onProgress = (_done) => {}) {
  let copied = 0;
  let already = 0;
  const failed = [];
  for (const { file, size } of card.files) {
    const to = path.join(folder, path.relative(card.root, file));
    try {
      await fs.promises.mkdir(path.dirname(to), { recursive: true });
      if (fs.existsSync(to)) {
        if (fs.statSync(to).size !== size) throw new Error("A different file is already there.");
        already++;
      } else {
        const part = `${to}.part`;
        await fs.promises.copyFile(file, part);
        if ((await fs.promises.stat(part)).size !== size) throw new Error("The copy came out a different size.");
        await fs.promises.rename(part, to);
        copied++;
      }
    } catch (err) {
      await fs.promises.rm(`${to}.part`, { force: true }).catch(() => {});
      failed.push(`${path.basename(file)}: ${err.message}`);
    }
    onProgress(copied + already + failed.length);
  }
  return { copied, already, failed, folder };
}
