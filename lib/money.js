import crypto from "node:crypto";

export const CATEGORIES = [
  "Groceries", "Eating out", "Housing", "Bills", "Transport", "Shopping", "Subscriptions",
  "Entertainment", "Health", "Travel", "Fees", "Cash", "Income", "Transfers", "Other",
];

/** @type {[string, RegExp][]} */
const RULES = [
  ["Transfers", /\b(transfer|xfer|zelle|payment thank you|autopay|credit card payment|online payment)\b/i],
  ["Income", /\b(payroll|salary|direct dep(osit)?|interest paid|tax refund)\b/i],
  ["Subscriptions", /\b(netflix|spotify|hulu|disney ?(plus|\+)|youtube ?(premium|tv)|apple\.com\/bill|prime video|openai|anthropic|claude|adobe|icloud|patreon)\b/i],
  ["Eating out", /\b(restaurant|cafe|coffee|starbucks|mcdonald'?s|burger|pizza|kfc|chipotle|doordash|uber ?eats|grubhub|taco|diner|bakery|wendy'?s|subway)\b/i],
  ["Groceries", /\b(grocer\w*|supermarket|walmart|aldi|kroger|safeway|publix|whole ?foods|trader joe'?s|costco|lidl|food (lion|mart))\b/i],
  ["Transport", /\b(uber|lyft|taxi|shell|exxon|chevron|texaco|gas station|fuel|parking|transit|metro|toll)\b/i],
  ["Housing", /\b(rent|mortgage|landlord|hoa)\b/i],
  ["Bills", /\b(electric\w*|water|internet|comcast|xfinity|verizon|t-mobile|at&t|insurance|utilit\w*|phone|digicel|flow)\b/i],
  ["Health", /\b(pharmacy|cvs|walgreens|doctor|dental|hospital|clinic|gym|fitness)\b/i],
  ["Travel", /\b(airline\w*|airbnb|hotel|expedia|booking\.com|delta air|jetblue)\b/i],
  ["Entertainment", /\b(cinema|movie|theat(er|re)|steam|playstation|xbox|nintendo|curseforge|ticketmaster|twitch)\b/i],
  ["Fees", /\b(fee|overdraft|interest charge)\b/i],
  ["Cash", /\b(atm|cash withdrawal)\b/i],
  ["Shopping", /\b(amazon|amzn|ebay|etsy|target|best buy|ikea|shein|temu|home depot)\b/i],
];

export function categorize(description, amount) {
  for (const [name, re] of RULES)
    if (re.test(description)) return name === "Income" && amount < 0 ? "Other" : name;
  return amount > 0 ? "Income" : "Other";
}

export function parseCsv(text) {
  const src = text.replace(/^\uFEFF/, "");
  const head = src.slice(0, 2000);
  const sep = [",", ";", "\t"].sort((a, b) => head.split(b).length - head.split(a).length)[0];
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (src[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === sep) {
      row.push(cell.trim());
      cell = "";
    } else if (c === "\n") {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = "";
    } else if (c !== "\r") cell += c;
  }
  if (cell || row.length) rows.push([...row, cell.trim()]);
  return rows.filter((r) => r.some(Boolean));
}

/** Reads 1,234.56 / 1.234,56 / (12.00) / $-5 / 12.00- as a number, or null. */
export function parseAmount(raw = "") {
  let s = raw.replace(/[^\d.,()+-]/g, "");
  if (!/\d/.test(s)) return null;
  const negative = /^\(.*\)$/.test(s) || s.includes("-");
  s = s.replace(/[()+-]/g, "");
  const decimal = /[.,]\d{1,2}$/.exec(s)?.[0][0];
  if (decimal === ",") s = s.replace(/\./g, "").replace(",", ".");
  else s = s.replace(/,/g, "");
  const n = Number(s);
  return Number.isFinite(n) ? (negative ? -n : n) : null;
}

function parseDates(values) {
  const parts = values.map((v) => /^(\d{1,4})[-/.](\d{1,2})[-/.](\d{1,4})/.exec(v));
  const dayFirst = parts.some((p) => p && p[1].length < 3 && Number(p[1]) > 12);
  return values.map((v, i) => {
    const p = parts[i];
    let y, m, d;
    if (p) {
      if (p[1].length === 4) [y, m, d] = [p[1], p[2], p[3]];
      else {
        y = p[3].length === 2 ? `20${p[3]}` : p[3];
        [m, d] = dayFirst ? [p[2], p[1]] : [p[1], p[2]];
      }
    } else {
      const t = new Date(v);
      if (!v || Number.isNaN(+t)) return null;
      [y, m, d] = [t.getFullYear(), t.getMonth() + 1, t.getDate()];
    }
    if (+m < 1 || +m > 12 || +d < 1 || +d > 31) return null;
    return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  });
}

/** Turns a bank's CSV export into transactions. Money out is negative. */
export function readStatement(text, source) {
  const rows = parseCsv(text);
  const find = (header, re) => header.findIndex((h) => re.test(h));
  const at = rows.findIndex((r) => find(r, /date/i) >= 0 && find(r, /amount|debit|withdraw|money out/i) >= 0);
  if (at < 0)
    throw new Error("This file has no Date and Amount columns. Export the statement from your bank as CSV and try again.");
  const h = rows[at];
  const body = rows.slice(at + 1);
  const col = {
    date: find(h, /date/i),
    desc: find(h, /desc|payee|merchant|narrat|details|memo|name/i),
    amount: find(h, /^(?!.*balance).*amount/i),
    out: find(h, /debit|withdraw|money out|paid out/i),
    in: find(h, /credit|deposit|money in|paid in/i),
  };
  const dates = parseDates(body.map((r) => r[col.date] ?? ""));
  const split = col.out >= 0 && col.in >= 0;
  const items = [];
  body.forEach((r, i) => {
    let amount;
    if (split) {
      const paid = parseAmount(r[col.out]);
      const got = parseAmount(r[col.in]);
      amount = paid ? -Math.abs(paid) : got ? Math.abs(got) : null;
    } else amount = parseAmount(r[col.amount >= 0 ? col.amount : col.out]);
    if (dates[i] && amount) items.push({ date: dates[i], desc: (r[col.desc] ?? "").replace(/\s+/g, " ") || "No description", amount });
  });
  if (!items.length) throw new Error("No transactions could be read from this file.");
  // Card exports often list purchases as positive numbers. People have more purchases than deposits.
  if (!split && items.filter((t) => t.amount > 0).length > items.length / 2)
    for (const t of items) t.amount = -t.amount;

  const seen = new Map();
  const transactions = items.map((t) => {
    const key = `${t.date}|${t.desc}|${Math.abs(t.amount)}`;
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    const id = crypto.createHash("sha1").update(`${key}|${n}`).digest("hex").slice(0, 16);
    return { id, ...t, source, category: categorize(t.desc, t.amount) };
  });
  return { transactions, skipped: body.length - items.length };
}

const round = (n) => Math.round(n * 100) / 100;

export function summarize(transactions, budgets, month) {
  const months = [...new Set(transactions.map((t) => t.date.slice(0, 7)))].sort().reverse();
  const chosen = month && months.includes(month) ? month : (months[0] ?? null);
  const byCategory = {};
  let spent = 0;
  let income = 0;
  for (const t of transactions) {
    if (!t.date.startsWith(chosen) || t.category === "Transfers") continue;
    if (t.category === "Income") income += t.amount;
    else {
      // Refunds lower the category they belong to.
      spent -= t.amount;
      byCategory[t.category] = (byCategory[t.category] ?? 0) - t.amount;
    }
  }
  const names = new Set([...Object.keys(byCategory), ...Object.keys(budgets)]);
  return {
    month: chosen,
    months,
    spent: round(spent),
    income: round(income),
    categories: [...names]
      .map((name) => ({ name, spent: round(byCategory[name] ?? 0), budget: budgets[name] ?? null }))
      .sort((a, b) => b.spent - a.spent),
  };
}
