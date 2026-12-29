/** A made-up report for a made-up shop. Dates follow `now`. */
export function sampleReport(now = new Date()) {
  const at = (days, hour, min = 0) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hour, min).toISOString();
  const job = (id, days, from, to, title, paid) => ({ id, title, start: at(days, from), end: at(days, to), paid, url: "https://example.com/event" });
  const day = (i) => at(i - 29, 12).slice(0, 10);
  const month = (i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - 6 + i, 15);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  };
  return {
    version: 1, at: at(0, Math.max(0, now.getHours() - 1), 5), business: "Sample Audio", note: "",
    brief: "Four jobs today, two with parts to sort out before noon. Google calls fell last month.",
    asks: [
      { id: "parts", ask: "Did you pick up the subwoofer for Sam?", todo: "Pick up the subwoofer for Sam", why: "The job starts at 9:00 AM", by: at(0, 23, 30) },
      { id: "quote", ask: "Did you send Alex a quote?", why: "The calendar says to quote after the check" },
      { id: "hours", ask: "Are your holiday hours on Google?", why: "Google asked on Monday", url: "https://example.com/hours" },
      { id: "follow", ask: "Did you call the 4 people who asked for quotes?", why: "No email replies yet" },
      { id: "reviews", ask: "Did you thank the 3 new reviewers?" },
    ],
    jobs: [
      ...[1, 3, 5, 5, 4, 2, 5, 4].flatMap((n, w) => Array.from({ length: n }, (_, i) => job(`old-${w}-${i}`, -7 * (8 - w) + (i % 2), 10, 12, "Older job", "full"))),
      job("a", 0, 9, 16, "Sam Example: 12 inch subwoofer, order it and pick it up early", "full"),
      job("b", 0, 9, 13, "Alex Sample: check the radio and give a quote", "none"),
      job("c", 0, 12, 19, "Kim Placeholder: new radio, needs parts", "part"),
      job("d", 0, 13, 17, "Dash camera cable", "warranty"),
      job("e", 2, 10, 12, "Front speakers", "part"),
    ],
    google: [102, 134, 115, 83, 121, 87].map((calls, i) => ({ month: month(i), calls, directions: 60 + ((i * 17) % 50), website: 81 - i * 6, views: 1300 + i * 90 })),
    reviews: [
      { name: "Pat Sample", stars: 5, at: at(-5, 12) },
      { name: "Lee Example", stars: 5, at: at(-9, 12), text: "Friendly, quick, and the sound is great." },
      { name: "Jo Test", stars: 4, at: at(-15, 12), text: "Good work, a short wait." },
    ],
    email: { address: "shop@example.com", unread: 19, span: "Last 30 days", items: [
      { from: "Google", subject: "Are you open on New Year's Day?", note: "Set your holiday hours", at: at(-1, 9), url: "https://example.com/mail" },
      { from: "Supplier", subject: "Your order has shipped", at: at(-2, 9) },
    ] },
    social: [
      { network: "Instagram", handle: "sample.cars", followers: 694, posts: 15, days: Array.from({ length: 30 }, (_, i) => ({ day: day(i), views: ((i * 7) % 13) * ((i % 4) + 1), reach: i % 4 })) },
      { network: "Instagram", handle: "sample.audio", followers: 468, posts: 1, days: Array.from({ length: 30 }, (_, i) => ({ day: day(i), views: (i * 5) % 11, reach: 0 })) },
    ],
  };
}
