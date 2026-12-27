import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";

const KEEP = 40;
const MAX_BYTES = 3e6;

/** Mail services that let a person create a password just for one app. */
export const MAIL_HOSTS = [
  { name: "Gmail", host: "imap.gmail.com", domains: ["gmail.com", "googlemail.com"], passwords: "https://myaccount.google.com/apppasswords", site: "https://mail.google.com/" },
  { name: "Yahoo Mail", host: "imap.mail.yahoo.com", domains: ["yahoo.com", "ymail.com", "rocketmail.com"], passwords: "https://login.yahoo.com/account/security", site: "https://mail.yahoo.com/" },
  { name: "iCloud Mail", host: "imap.mail.me.com", domains: ["icloud.com", "me.com", "mac.com"], passwords: "https://account.apple.com/", site: "https://www.icloud.com/mail" },
];

export function serviceFor(address) {
  const domain = String(address).trim().toLowerCase().split("@")[1];
  if (!domain) throw new Error("Type the whole email address.");
  const s = MAIL_HOSTS.find((x) => x.domains.includes(domain));
  if (!s) throw new Error("Homebase can read Gmail, Yahoo Mail and iCloud Mail so far.");
  return s;
}

const connect = (address, password) =>
  new ImapFlow({ host: serviceFor(address).host, port: 993, secure: true, auth: { user: address, pass: password }, logger: false, connectionTimeout: 20000 });

/** Opens the inbox read-only, so looking at mail here never marks it as read or changes it. */
async function withInbox(account, fn, make = connect) {
  const client = make(account.address, account.password);
  client.on?.("error", () => {}); // a dropped connection also rejects the call in progress
  try {
    await client.connect();
  } catch (err) {
    if (err.authenticationFailed)
      throw new Error(`${serviceFor(account.address).name} did not accept that app password. Create a new one and try again.`);
    throw new Error("The mail service could not be reached. Check your internet connection and try again.");
  }
  try {
    const lock = await client.getMailboxLock("INBOX", { readOnly: true });
    try {
      return await fn(client);
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => {});
  }
}

export function fetchInbox(account, make) {
  return withInbox(account, async (client) => {
    const total = client.mailbox.exists;
    if (!total) return [];
    const list = [];
    for await (const m of client.fetch(`${Math.max(1, total - KEEP + 1)}:*`, { uid: true, envelope: true, flags: true, internalDate: true })) {
      const from = m.envelope.from?.[0];
      list.push({
        uid: m.uid,
        from: from?.name || from?.address || "Unknown sender",
        address: from?.address ?? "",
        subject: m.envelope.subject || "No subject",
        at: +new Date(m.internalDate ?? m.envelope.date),
        unread: !m.flags.has("\\Seen"),
      });
    }
    return list.sort((a, b) => b.at - a.at);
  }, make);
}

/** Reads one message as plain text. Pictures and trackers in it are never loaded. */
export function fetchMessage(account, uid, make) {
  return withInbox(account, async (client) => {
    const m = await client.fetchOne(String(uid), { source: { maxLength: MAX_BYTES } }, { uid: true });
    if (!m) throw new Error("That email is no longer in the inbox.");
    const mail = await simpleParser(m.source, { skipImageLinks: true });
    // Picture and link addresses in a designed email come through as long "[https://...]" runs.
    const text = (mail.html ? (mail.text ?? "").replace(/\s?\[(https?:|cid:|data:)[^\]\s]*\]/g, "") : mail.text ?? "").replace(/\n{3,}/g, "\n\n");
    return { text: text.trim() || "This email has no text.", files: mail.attachments.map((a) => a.filename).filter(Boolean) };
  }, make);
}
