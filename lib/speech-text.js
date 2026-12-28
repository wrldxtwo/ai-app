/** Turns what an agent wrote into short pieces to read aloud. Spanish is marked with <es> so it gets a Spanish voice. */
export const LONGEST = 700;

export const unmark = (text) => text.replace(/<\/?es>/gi, "");

const plain = (s) =>
  s
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/^\s*\|.*\|\s*$/gm, " ") // tables are for reading
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "the link")
    .replace(/^\s*(#{1,6}|[-*]|\d+[.)])\s+/gm, "")
    .replace(/[*_`#>~]/g, "")
    .replace(/([^.!?:;,\s])\s*\n+/g, "$1. ")
    .replace(/\s+/g, " ")
    .trim();

export function forSpeech(text) {
  const parts = [];
  let used = 0;
  for (const [i, bit] of text.split(/<es>([\s\S]*?)<\/es>/i).entries()) {
    let t = plain(unmark(bit));
    if (!/[\p{L}\p{N}]/u.test(t)) continue;
    const lang = i % 2 ? "es" : "en";
    if (used + t.length > LONGEST) {
      const cut = t.slice(0, LONGEST - used);
      const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
      if (end > 0) parts.push({ lang, text: cut.slice(0, end + 1) });
      parts.push({ lang: "en", text: "The rest is on your screen." });
      break;
    }
    used += t.length;
    parts.push({ lang, text: t });
  }
  return parts;
}
