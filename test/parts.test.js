import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseAmount, readStatement, summarize } from "../lib/money.js";
import { claimSetupCode, fetchBank } from "../lib/bank.js";
import { BATCH, BUILT_IN, SpanishBot } from "../lib/spanish.js";
import { VideoLibrary } from "../lib/media.js";
import { Store } from "../lib/store.js";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "homebase-"));

test("amounts", () => {
  for (const [raw, n] of [["1,234.56", 1234.56], ["1.234,56", 1234.56], ["(12.00)", -12], ["$-5", -5], ["12.00-", -12], ["1,234", 1234], ["", null], ["n/a", null]])
    assert.equal(parseAmount(raw), n, raw);
});

test("statements: signed amounts, debit and credit columns, and card exports", () => {
  const signed = readStatement('Account: 1\n\nDate,Description,Amount,Balance\n12/03/2026,"NETFLIX, INC",-15.49,100\n12/04/2026,PAYROLL,900.00,1000\n12/05/2026,STARBUCKS,-4.00,996', "a");
  assert.deepEqual(signed.transactions.map((t) => [t.date, t.amount, t.category]), [["2026-12-03", -15.49, "Subscriptions"], ["2026-12-04", 900, "Income"], ["2026-12-05", -4, "Eating out"]]);
  const split = readStatement("Date;Details;Debit;Credit\n25/12/2026;Rent;500,00;\n26/12/2026;Salary;;1.000,00", "b");
  assert.deepEqual(split.transactions.map((t) => [t.date, t.amount]), [["2026-12-25", -500], ["2026-12-26", 1000]]);
  const card = readStatement("Date,Description,Amount\n2026-12-01,Shop A,10\n2026-12-02,Shop B,20\n2026-12-03,Refund,-5", "c");
  assert.deepEqual(card.transactions.map((t) => t.amount), [-10, -20, 5]);
  assert.throws(() => readStatement("a,b\n1,2", "d"), /Date and Amount/);
});

test("repeated purchases on one day are both kept, and importing twice adds nothing", () => {
  const csv = "Date,Description,Amount\n2026-12-01,Coffee,-3\n2026-12-01,Coffee,-3";
  const ids = readStatement(csv, "a").transactions.map((t) => t.id);
  assert.equal(new Set(ids).size, 2);
  assert.deepEqual(readStatement(csv, "b").transactions.map((t) => t.id), ids);
});

test("spending leaves out transfers and nets refunds", () => {
  const t = (date, amount, category) => ({ date, amount, category });
  const s = summarize([t("2026-12-01", -50, "Shopping"), t("2026-12-02", 10, "Shopping"), t("2026-12-03", -300, "Transfers"), t("2026-12-04", 900, "Income"), t("2026-11-04", -7, "Other")], { Groceries: 100 });
  assert.equal(s.spent, 40);
  assert.equal(s.income, 900);
  assert.deepEqual(s.categories, [{ name: "Shopping", spent: 40, budget: null }, { name: "Groceries", spent: 0, budget: 100 }]);
});

test("bank link: only accepts SimpleFIN, and reads transactions", async () => {
  const code = (u) => Buffer.from(u).toString("base64");
  const never = () => assert.fail("must not be contacted");
  await assert.rejects(claimSetupCode(code("https://evil.example/claim"), never), /does not come from/);
  await assert.rejects(claimSetupCode(code("https://simplefin.org.evil.example/x"), never), /does not come from/);
  await assert.rejects(claimSetupCode("hello", never));
  const access = await claimSetupCode(code("https://bridge.simplefin.org/simplefin/claim/abc"), async () => new Response("https://user:p%40ss@bridge.simplefin.org/simplefin"));
  const now = Date.parse("2026-12-27T00:00Z");
  const r = await fetchBank(access, async (url, opt) => {
    assert.match(url, /^https:\/\/bridge\.simplefin\.org\/simplefin\/accounts\?version=2&start-date=\d+$/);
    assert.equal(opt.headers.Authorization, `Basic ${Buffer.from("user:p@ss").toString("base64")}`);
    return Response.json({ errlist: [{ code: "con.auth", msg: "Sign in again" }], accounts: [{ id: "1", name: "Checking", currency: "USD", balance: "10.50", "balance-date": now / 1000, transactions: [{ id: "a", posted: now / 1000, amount: "-4.20", description: "KFC" }, { id: "b", posted: 0, pending: true, amount: "-1", description: "x" }] }] });
  }, now);
  assert.equal(r.accounts[0].balance, 10.5);
  assert.deepEqual(r.transactions.map((t) => [t.date, t.amount, t.category]), [["2026-12-27", -4.2, "Eating out"]]);
  assert.deepEqual(r.problems, ["Sign in again"]);
});

test("spanish: a batch every two hours, no repeats, then asks for more", async () => {
  let asked = 0;
  const bot = new SpanishBot({ store: new Store(tmp()), onChange() {}, generate: async () => (asked++, [{ es: "nuevo uno", en: "", example: "", exampleEn: "" }]) });
  const t0 = Date.now();
  await bot.tick(t0);
  await bot.tick(t0 + 3600e3);
  assert.equal(bot.state.words.length, BATCH);
  await bot.tick(t0 + 7200e3);
  assert.equal(bot.state.words.length, 2 * BATCH);
  for (let i = 0; i < 40; i++) await bot.more();
  assert.equal(new Set(bot.state.words.map((w) => w.es)).size, bot.state.words.length);
  assert.equal(bot.state.words.length, BUILT_IN.length + 1);
  assert.ok(asked > 0);
  for (const w of BUILT_IN) assert.ok(w.es && w.en && w.example && w.exampleEn, JSON.stringify(w));
});

test("videos: finds files and serves byte ranges only by id", async () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, "sub"));
  fs.writeFileSync(path.join(dir, "sub", "a.mp4"), "0123456789");
  fs.writeFileSync(path.join(dir, "notes.txt"), "x");
  const lib = new VideoLibrary();
  const [v, ...none] = await lib.scan([dir, path.join(dir, "missing")]);
  assert.equal(none.length, 0);
  assert.equal(v.path, undefined);
  const get = (range, id = v.id) => lib.respond(new Request(`media://video/${id}`, range ? { headers: { range } } : {}));
  assert.equal(await (await get()).text(), "0123456789");
  const part = await get("bytes=2-4");
  assert.equal(part.status, 206);
  assert.equal(part.headers.get("content-range"), "bytes 2-4/10");
  assert.equal(await part.text(), "234");
  assert.equal(await (await get("bytes=-3")).text(), "789");
  assert.equal((await get("bytes=50-")).status, 416);
  assert.equal((await get(null, "nope")).status, 404);
});

test("a damaged data file is kept aside, not lost", () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "state.json"), "{oops");
  assert.deepEqual(new Store(dir).load("state", {}), {});
  assert.ok(fs.readdirSync(dir)[0].includes("damaged"));
});
