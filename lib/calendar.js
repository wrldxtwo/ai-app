import ICAL from "ical.js";

const DAY = 864e5;
const pad = (n) => String(n).padStart(2, "0");
const dayOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Accepts the private iCal link that Google Calendar and most other calendars offer. */
export function cleanLink(raw) {
  let url;
  try {
    url = new URL(String(raw).trim().replace(/^webcal:/i, "https:"));
  } catch {
    throw new Error("Paste the whole secret address, starting with https://");
  }
  if (url.protocol !== "https:") throw new Error("Paste the whole secret address, starting with https://");
  if (url.hostname === "calendar.google.com" && !url.pathname.endsWith(".ics"))
    throw new Error("That is a normal calendar page. Copy the one called Secret address in iCal format, which ends in .ics.");
  return url.href;
}

/** Lists events in a time range, with repeating events and moved or canceled repeats worked out. */
export function readCalendar(text, from, to) {
  let root;
  try {
    root = new ICAL.Component(ICAL.parse(text));
  } catch {
    throw new Error("That link did not return a calendar.");
  }
  if (root.name !== "vcalendar") throw new Error("That link did not return a calendar.");
  for (const z of root.getAllSubcomponents("vtimezone")) {
    const zone = new ICAL.Timezone(z);
    if (!ICAL.TimezoneService.has(zone.tzid)) ICAL.TimezoneService.register(zone);
  }
  const masters = [];
  const changed = new Map();
  for (const v of root.getAllSubcomponents("vevent")) {
    const e = new ICAL.Event(v);
    if (!e.startDate) continue;
    if (e.isRecurrenceException()) changed.set(e.uid, [...(changed.get(e.uid) ?? []), e]);
    else masters.push(e);
  }
  const out = [];
  const add = (item, start, end) => {
    if (item.component.getFirstPropertyValue("status") === "CANCELLED") return;
    const s = start.toJSDate();
    const f = (end ?? start).toJSDate();
    if (+f < from || +s > to || (+f === from && +s < from)) return;
    out.push({
      id: `${item.uid}|${+s}`,
      title: item.summary || "Busy",
      where: item.location || "",
      start: +s,
      end: +f,
      day: dayOf(+s < from ? new Date(from) : s),
      allDay: start.isDate,
    });
  };
  const known = new Set(masters.map((m) => m.uid));
  for (const e of masters) {
    for (const x of changed.get(e.uid) ?? []) e.relateException(x);
    if (!e.isRecurring()) {
      add(e, e.startDate, e.endDate);
      continue;
    }
    const steps = e.iterator();
    for (let i = 0, next; i < 20000 && (next = steps.next()); i++) {
      if (+next.toJSDate() > to + DAY) break;
      const o = e.getOccurrenceDetails(next);
      add(o.item, o.startDate, o.endDate);
    }
  }
  for (const [uid, list] of changed) if (!known.has(uid)) for (const x of list) add(x, x.startDate, x.endDate);
  return out.sort((a, b) => a.day.localeCompare(b.day) || Number(b.allDay) - Number(a.allDay) || a.start - b.start);
}

export async function fetchCalendar(link, fetchFn = fetch, now = new Date()) {
  const res = await fetchFn(link, { signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`The calendar could not be read (error ${res.status}). Check that its secret address has not been reset.`);
  const from = +new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return readCalendar(await res.text(), from, from + 31 * DAY);
}
