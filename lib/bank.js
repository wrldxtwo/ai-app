import crypto from "node:crypto";
import { categorize } from "./money.js";

/**
 * Read-only bank link through SimpleFIN Bridge. The person signs in to their bank on SimpleFIN's own
 * site and pastes a one-time setup code here. Homebase never sees a bank login, and this link can
 * only read balances and transactions.
 */
export const BANK_SITE = "https://bridge.simplefin.org/";
const DAY = 86400;

const isSimplefin = (url) =>
  url.protocol === "https:" && (url.hostname === "simplefin.org" || url.hostname.endsWith(".simplefin.org"));

export async function claimSetupCode(code, fetchFn = fetch) {
  let url;
  try {
    url = new URL(Buffer.from(code.trim(), "base64").toString("utf8"));
  } catch {
    throw new Error("That is not a SimpleFIN setup code. Copy the whole code and paste it again.");
  }
  if (!isSimplefin(url)) throw new Error("That code does not come from SimpleFIN, so it was not used.");
  const res = await fetchFn(url.href, { method: "POST", headers: { "Content-Length": "0" } });
  if (res.status === 403)
    throw new Error("That setup code was already used or has expired. If you did not use it yourself, turn it off on SimpleFIN. Then create a new one.");
  if (!res.ok) throw new Error(`SimpleFIN could not link the bank (error ${res.status}). Try again later.`);
  const access = (await res.text()).trim();
  if (!isSimplefin(new URL(access))) throw new Error("SimpleFIN sent back an unexpected address, so it was not used.");
  return access;
}

/** Fetches up to the last 89 days (SimpleFIN allows 90 per request). */
export async function fetchBank(access, fetchFn = fetch, now = Date.now()) {
  const url = new URL(access);
  const auth = Buffer.from(`${decodeURIComponent(url.username)}:${decodeURIComponent(url.password)}`).toString("base64");
  url.username = "";
  url.password = "";
  const start = Math.floor(now / 1000) - 89 * DAY;
  const res = await fetchFn(`${url.href.replace(/\/$/, "")}/accounts?version=2&start-date=${start}`, {
    headers: { Authorization: `Basic ${auth}` },
  });
  if (res.status === 402) throw new Error("SimpleFIN says the subscription needs payment. Check your account there.");
  if (res.status === 403) throw new Error("SimpleFIN no longer accepts this link. Link the bank again.");
  if (!res.ok) throw new Error(`SimpleFIN could not be read (error ${res.status}). Try again later.`);
  const data = await res.json();
  const accounts = [];
  const transactions = [];
  for (const a of data.accounts ?? []) {
    const source = `Bank: ${a.name}`;
    accounts.push({ id: a.id, name: a.name, balance: Number(a.balance), currency: a.currency, at: a["balance-date"] * 1000 });
    for (const t of a.transactions ?? []) {
      const amount = Number(t.amount);
      const when = t.transacted_at || t.posted;
      if (!when || !Number.isFinite(amount) || t.pending) continue;
      const desc = t.description || "No description";
      transactions.push({
        id: crypto.createHash("sha1").update(`${a.id}|${t.id}`).digest("hex").slice(0, 16),
        date: new Date(when * 1000).toISOString().slice(0, 10),
        desc,
        amount,
        source,
        category: categorize(desc, amount),
      });
    }
  }
  const problems = [...(data.errlist ?? []), ...(data.errors ?? [])].map((e) => (typeof e === "string" ? e : e.msg));
  return { accounts, transactions, problems: problems.filter(Boolean) };
}
