/** Unpacks .tar.bz2 files. Windows' own tar only reads bzip2 on newer versions, so Homebase does it itself. */
import fs from "node:fs";
import path from "node:path";

const BLOCK = 0x314159265359;
const END = 0x177245385090;

export function bunzip(buf) {
  let pos = 0; // next byte
  let hold = 0; // bits already read from buf, newest at the bottom
  let left = 0;
  const bits = (n) => {
    if (n > 24) return bits(n - 24) * 0x1000000 + bits(24);
    while (left < n) {
      if (pos >= buf.length) throw new Error("The download is incomplete.");
      hold = ((hold & 0xffffff) << 8) | buf[pos++];
      left += 8;
    }
    left -= n;
    return (hold >>> left) & ((1 << n) - 1);
  };

  const out = [];
  while (pos < buf.length) {
    if (bits(24) !== 0x425a68) throw new Error("This is not a bzip2 file.");
    const size = (bits(8) - 48) * 100000;
    const tt = new Uint32Array(size);
    for (;;) {
      const mark = bits(48);
      if (mark === END) break;
      if (mark !== BLOCK) throw new Error("The download is damaged.");
      bits(32); // checksum: the whole file was already checked with SHA-256
      bits(1);
      out.push(block(tt, size));
    }
    bits(32);
    left -= left % 8; // the next stream starts on a whole byte
    pos -= left / 8;
    left = 0;
  }
  return Buffer.concat(out);

  function block(tt, size) {
    const start = bits(24);
    const groups16 = bits(16);
    const symbols = [];
    for (let i = 0; i < 16; i++)
      if (groups16 & (0x8000 >> i)) {
        const row = bits(16);
        for (let j = 0; j < 16; j++) if (row & (0x8000 >> j)) symbols.push(i * 16 + j);
      }
    const nGroups = bits(3);
    const nSelectors = bits(15);
    const order = [...Array(nGroups).keys()];
    const selectors = new Uint8Array(nSelectors);
    for (let i = 0; i < nSelectors; i++) {
      let j = 0;
      while (bits(1)) j++;
      const [g] = order.splice(j, 1);
      order.unshift(g);
      selectors[i] = g;
    }
    const alpha = symbols.length + 2;
    const tables = [];
    for (let g = 0; g < nGroups; g++) {
      let len = bits(5);
      const lens = new Uint8Array(alpha);
      for (let i = 0; i < alpha; i++) {
        while (bits(1)) len += bits(1) ? -1 : 1;
        lens[i] = len;
      }
      tables.push(codes(lens));
    }

    const counts = new Int32Array(256);
    const mtf = Uint8Array.from(symbols);
    let n = 0;
    let run = 0;
    let step = 1;
    let group = -1;
    let inGroup = 0;
    let table;
    for (;;) {
      if (!inGroup--) {
        table = tables[selectors[++group]];
        inGroup = 49;
      }
      let len = table.min;
      let code = bits(len);
      while (code > table.limit[len]) {
        if (++len > 20) throw new Error("The download is damaged.");
        code = (code << 1) | bits(1);
      }
      const sym = table.perm[code - table.base[len]];
      if (sym < 2) {
        run += step << sym;
        step <<= 1;
        continue;
      }
      if (run) {
        if (n + run > size) throw new Error("The download is damaged.");
        counts[mtf[0]] += run;
        tt.fill(mtf[0], n, n + run);
        n += run;
        run = 0;
        step = 1;
      }
      if (sym === alpha - 1) break;
      if (n >= size) throw new Error("The download is damaged.");
      const byte = mtf[sym - 1];
      mtf.copyWithin(1, 0, sym - 1);
      mtf[0] = byte;
      counts[byte]++;
      tt[n++] = byte;
    }

    for (let i = 0, sum = 0; i < 256; i++) [counts[i], sum] = [sum, sum + counts[i]];
    for (let i = 0; i < n; i++) tt[counts[tt[i] & 255]++] |= i << 8;

    let made = Buffer.allocUnsafe(n * 2);
    let at = 0;
    let p = n ? tt[start] >>> 8 : 0;
    let same = 0;
    let prev = -1;
    for (let i = 0; i < n; i++) {
      const v = tt[p];
      const byte = v & 255;
      p = v >>> 8;
      if (at + 260 > made.length) made = Buffer.concat([made], made.length * 2);
      if (same === 4) {
        made.fill(prev, at, at + byte); // four in a row are followed by a count of how many more
        at += byte;
        same = 0;
        prev = -1;
        continue;
      }
      same = byte === prev ? same + 1 : 1;
      prev = byte;
      made[at++] = byte;
    }
    return made.subarray(0, at);
  }
}

/** Decoding table for one set of code lengths. */
function codes(lens) {
  const min = Math.min(...lens);
  const perm = [];
  const limit = new Int32Array(22).fill(-1);
  const base = new Int32Array(22);
  let code = 0;
  for (let len = min; len <= 20; len++) {
    base[len] = code - perm.length;
    for (let i = 0; i < lens.length; i++)
      if (lens[i] === len) {
        perm.push(i);
        code++;
      }
    limit[len] = code - 1;
    code <<= 1;
  }
  return { min, perm, limit, base };
}

/** Writes the files of a tar archive into `dir`, without the archive's own top folder. */
export function untar(tar, dir) {
  const root = path.resolve(dir);
  const field = (at, from, len) => tar.toString("utf8", at + from, at + from + len).split("\0")[0];
  for (let at = 0; at + 512 <= tar.length && tar[at]; ) {
    const size = parseInt(field(at, 124, 12).trim() || "0", 8);
    const prefix = field(at, 257, 5) === "ustar" ? field(at, 345, 155) : "";
    const name = (prefix ? `${prefix}/` : "") + field(at, 0, 100);
    const kind = String.fromCharCode(tar[at + 156]);
    const inner = name.split("/").filter((p) => p && p !== ".").slice(1).join("/");
    const target = path.resolve(root, inner);
    if (inner && target.startsWith(root + path.sep)) {
      if (kind === "5") fs.mkdirSync(target, { recursive: true });
      else if (kind === "0" || kind === "\0") {
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, tar.subarray(at + 512, at + 512 + size));
      }
    }
    at += 512 + Math.ceil(size / 512) * 512;
  }
}
