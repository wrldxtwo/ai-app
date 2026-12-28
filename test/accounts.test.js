import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { cleanLink, readCalendar } from "../lib/calendar.js";
import { fetchInbox, fetchMessage, serviceFor } from "../lib/mail.js";
import { fetchSocial } from "../lib/social.js";
import { Accounts } from "../lib/accounts.js";
import { Store } from "../lib/store.js";
import { clampSize, place, placePanel, stretch } from "../lib/hud-place.js";
import { PcStats } from "../lib/stats.js";

const cal = (body) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${body.trim().split("\n").join("\r\n")}\r\nEND:VCALENDAR`;

process.env.TZ = "UTC"; // the expected times below are written for it
test("calendar: repeats, moved and canceled repeats, time zones and all-day events", () => {
  const text = cal(`
BEGIN:VTIMEZONE
TZID:America/New_York
BEGIN:STANDARD
DTSTART:20071104T020000
RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU
TZOFFSETFROM:-0400
TZOFFSETTO:-0500
END:STANDARD
END:VTIMEZONE
BEGIN:VEVENT
UID:w
SUMMARY:Class
DTSTART;TZID=America/New_York:20261207T090000
DTEND;TZID=America/New_York:20261207T100000
RRULE:FREQ=WEEKLY
EXDATE;TZID=America/New_York:20270104T090000
END:VEVENT
BEGIN:VEVENT
UID:w
RECURRENCE-ID;TZID=America/New_York:20261228T090000
SUMMARY:Class (moved)
DTSTART;TZID=America/New_York:20261229T110000
DTEND;TZID=America/New_York:20261229T120000
END:VEVENT
BEGIN:VEVENT
UID:d
SUMMARY:New Year
DTSTART;VALUE=DATE:20270101
DTEND;VALUE=DATE:20270102
END:VEVENT
BEGIN:VEVENT
UID:x
SUMMARY:Off
STATUS:CANCELLED
DTSTART:20261230T100000Z
DTEND:20261230T110000Z
END:VEVENT
BEGIN:VEVENT
UID:old
SUMMARY:Old
DTSTART:20200101T100000Z
DTEND:20200101T110000Z
END:VEVENT`);
  const events = readCalendar(text, Date.parse("2026-12-27T00:00Z"), Date.parse("2027-01-13T00:00Z"));
  assert.deepEqual(events.map((e) => [e.title, new Date(e.start).toISOString().slice(0, 16)]), [
    ["Class (moved)", "2026-12-29T16:00"], ["New Year", "2027-01-01T00:00"], ["Class", "2027-01-11T14:00"]]);
  assert.equal(events[1].allDay, true);
  assert.throws(() => readCalendar("<html>", 0, 1), /did not return a calendar/);
});

test("calendar links", () => {
  assert.equal(cleanLink(" webcal://x.com/a.ics "), "https://x.com/a.ics");
  assert.throws(() => cleanLink("https://calendar.google.com/calendar/r"), /Secret address/);
  assert.throws(() => cleanLink("nope"));
});

function fakeImap({ reject } = {}) {
  const log = [];
  return { log, make: () => ({
    mailbox: { exists: 2 },
    connect: async () => { if (reject) throw Object.assign(new Error("x"), { authenticationFailed: true }); },
    getMailboxLock: async (box, opt) => (log.push([box, opt]), { release: () => log.push("release") }),
    async *fetch() {
      yield { uid: 1, envelope: { from: [{ name: "", address: "a@b.c" }], subject: "Old" }, flags: new Set(["\\Seen"]), internalDate: new Date(1) };
      yield { uid: 2, envelope: { from: [{ name: "Ann", address: "ann@b.c" }] }, flags: new Set(), internalDate: new Date(2) };
    },
    fetchOne: async () => ({ source: Buffer.from("Subject: Hi\r\nContent-Type: text/html\r\n\r\n<p>Hello <b>there</b></p><img src='https://track.example/x.gif'><script>bad()</script>") }),
    logout: async () => log.push("logout"),
  }) };
}
const login = { address: "me@gmail.com", password: "p" };

test("email: inbox is opened read-only, newest first, and messages come back as plain text", async () => {
  const f = fakeImap();
  const list = await fetchInbox(login, f.make);
  assert.deepEqual(list.map((m) => [m.uid, m.from, m.subject, m.unread]), [[2, "Ann", "No subject", true], [1, "a@b.c", "Old", false]]);
  assert.deepEqual(f.log, [["INBOX", { readOnly: true }], "release", "logout"]);
  const m = await fetchMessage(login, 2, f.make);
  assert.equal(m.text, "Hello there");
  await assert.rejects(fetchInbox(login, fakeImap({ reject: true }).make), /Gmail did not accept/);
  assert.equal(serviceFor("x@Yahoo.com").name, "Yahoo Mail");
  assert.throws(() => serviceFor("x@corp.example"), /so far/);
});

test("social: reads each account, ignores empty rows, and never repeats the key in an error", async () => {
  // Same shape as the real reply on 27 December 2026.
  const reply = (url) => (!url.includes("/instagram?") ? Response.json({ error: "none", code: "user_error" }, { status: 400 }) : Response.json({ data: url.includes("followers_count")
    ? [{ account_name: "one", followers_count: 468, media_count: 1 }, { account_name: "two", followers_count: 694, media_count: 15 }]
    : [{ account_name: "one", media_id: null }, { account_name: "two", media_id: "9", timestamp: "2026-12-20T10:00:00", media_caption: "Car", media_permalink: "https://www.instagram.com/p/x/", media_like_count: 5, media_views: 80 }] }));
  const got = await fetchSocial("KEY", async (u) => reply(u));
  assert.deepEqual(got.map((a) => [a.handle, a.followers, a.recent.length]), [["one", 468, 0], ["two", 694, 1]]);
  assert.equal(got[1].recent[0].views, 80);
  const bad = fetchSocial("KEY", async () => Response.json({ error: "bad KEY", code: "user_error" }, { status: 400 }));
  await assert.rejects(bad, (e) => /did not accept/.test(e.message) && !e.message.includes("KEY"));
  await assert.rejects(fetchSocial("KEY", async () => Response.json({ data: [{ account_name: "Upgrade your plan" }] })), /run out/);
});

test("social: YouTube and TikTok sit next to Instagram, once each, with safe links", async () => {
  const rows = {
    youtube: [[{ account_name: "Chan", subscriber_count: "12", video_count: 3 }, { account_name: "Chan", subscriber_count: "12", video_count: 3 }], [{ account_name: "Chan", video: "v", published_at: "2026-12-20", video_title: "Ep 1", videourl: "https://www.youtube.com/watch?v=v", video_view_count: 90 }, { account_name: "Chan", video: "v" }]],
    tiktok_organic: [[{ account_name: "Tok", username: "tok", total_followers_count: 7, videos_count: 1 }], [{ account_name: "Tok", video_id: "t", video_create_datetime: "2026-12-21T10:00:00", video_share_url: "https://evil.example/x" }]],
  };
  const got = await fetchSocial("KEY", async (u) => {
    const [id] = new URL(u).pathname.slice(1).split("/");
    if (!rows[id]) return Response.json({ code: "user_error" }, { status: 400 });
    return Response.json({ data: rows[id][/subscriber_count|total_followers/.test(u) ? 0 : 1] });
  });
  assert.deepEqual(got.map((a) => [a.network, a.followers, a.url, a.recent.length, a.recent[0].url]), [["YouTube", 12, null, 1, "https://www.youtube.com/watch?v=v"], ["TikTok", 7, "https://www.tiktok.com/@tok", 1, null]]);
});

test("accounts: a bad login is not kept, passwords stay out of saved data, and removing forgets them", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hb-"));
  const kept = new Map();
  const secrets = { get: (n) => kept.get(n) ?? null, set: (n, v) => (v == null ? kept.delete(n) : kept.set(n, v)) };
  let ok = false;
  const store = new Store(dir);
  const a = new Accounts({ store, secrets, onChange() {}, readers: { inbox: async (l) => { if (!ok) throw new Error("wrong"); assert.equal(l.password, "abcdefgh"); return []; }, calendar: async () => [{ day: "2026-12-27", start: 1, title: "x" }] } });
  await assert.rejects(a.addMail("me@gmail.com", "abcd efgh"), /wrong/);
  assert.equal(kept.size, 0);
  assert.equal(a.data.mail.length, 0);
  ok = true;
  await a.addMail("Me@gmail.com", "abcd efgh");
  await assert.rejects(a.addMail("me@gmail.com", "x"), /already/);
  await a.addCalendar("", "https://calendar.google.com/calendar/ical/x/basic.ics");
  store.flush();
  const saved = fs.readFileSync(path.join(dir, "accounts.json"), "utf8");
  assert.ok(!saved.includes("abcdefgh") && !saved.includes("basic.ics"));
  assert.equal(a.events()[0].calendar, "My calendar");
  a.remove("mail", a.data.mail[0].id);
  a.remove("calendar", a.data.calendars[0].id);
  assert.equal(kept.size, 0);
  store.flush();
});

test("ring stays on screen and the panel opens on the roomier side", () => {
  const area = { x: 0, y: 0, width: 1366, height: 728 };
  assert.deepEqual(place(100, { x: 5000, y: -50 }, area), { x: 1266, y: 0, width: 100, height: 100 });
  const p = placePanel(place(460, null, area), area);
  assert.ok(p.x >= 488 && p.x + p.width <= 1366);
  assert.ok(placePanel({ x: 900, y: 0, width: 460, height: 460 }, area).x < 200);
});

test("pc readings parse, clamp and stop", async () => {
  const seen = [];
  const s = new PcStats({ onSample: (x) => seen.push(x), command: [process.execPath, ["-e", "console.log('junk');console.log(JSON.stringify({gpu:140.4,gpuName:'Card',down:5,up:null}));setInterval(()=>{},1e3)"]] });
  s.watch(true);
  for (let i = 0; i < 100 && !s.extra; i++) await new Promise((r) => setTimeout(r, 20));
  s.sample();
  assert.deepEqual([seen[0].gpu, seen[0].gpuName, seen[0].down, seen[0].up], [100, "Card", 5, null]);
  assert.ok(seen[0].disk.total > 0 && seen[0].cpu >= 0 && seen[0].cpu <= 100);
  s.stop();
  assert.equal(s.child, null);
});

test("glass can be fully solid, and pulling an edge keeps the opposite edge still", () => {
  assert.deepEqual([clampSize("glass", 0), clampSize("glass", 99), clampSize("ring", "x")], [0, 64, 520]);
  const b = { x: 100, y: 100, width: 900, height: 600 };
  assert.deepEqual(stretch(b, "se", 50, -20), { x: 100, y: 100, width: 950, height: 580 });
  assert.deepEqual(stretch(b, "nw", 500, 30), { x: 320, y: 130, width: 680, height: 570 });
});
