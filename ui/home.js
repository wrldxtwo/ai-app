"use strict";
// The Home tab. Loaded before app.js, whose helpers it uses.

/** The conversation with the main agent, kept up to date. `empty` makes what shows before anything was said. */
function chatPane(empty) {
  const chat = h("div", { class: "chat", "aria-label": "Conversation with the main agent" });
  const status = h("div");
  let shown = -1;
  let busy = null;
  const update = () => {
    if (shown !== S.chat.length || busy !== S.mainBusy) {
      const atEnd = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 80 || shown < 0;
      if (shown !== S.chat.length) live.main = "";
      shown = S.chat.length;
      busy = S.mainBusy;
      chat.replaceChildren(...S.chat.slice(-200).map((m) => {
        if (m.who === "helper")
          return h("div", { class: "msg helper" }, h("span", { class: "dot" }), h("button", { type: "button", onclick: () => { openJobs.add(m.jobId); go(m.agent); } }, m.title), m.text);
        if (m.who === "note") return h("div", { class: "msg muted small" }, m.text);
        return h("div", { class: `msg ${m.who}` }, m.who === "you" ? m.text : md(m.text));
      }));
      if (!S.chat.length) chat.append(empty());
      chat.append(h("div", { class: "msg", id: "live-main" }));
      drawLive("main");
      if (atEnd) chat.scrollTop = chat.scrollHeight;
    }
    status.replaceChildren(...(S.mainError
      ? [h("div", { class: "notice warn row between" }, h("p", {}, S.mainError), btn("Try again", () => call("retryMain")))]
      : S.mainBusy ? [h("div", { class: "row between muted small" }, h("span", { class: "row" }, h("span", { class: "dot running" }), "Main agent is working"), btn("Stop", () => call("stopMain"), "quiet"))] : []));
  };
  return { el: [chat, status], update };
}
/** Things to try. Pressing one puts it in the box, ready to send or change. */
const starter = (text, tries, write) => h("div", { class: "starter" }, h("p", {}, text),
  h("div", { class: "row wrap" }, tries.map((t) => btn(t, () => { const box = write.querySelector("textarea"); box.value = t; box.focus(); }))));

function viewHome() {
  const time = h("b");
  const state = h("span");
  const facts = Object.fromEntries([["tl", "calendar"], ["tr", "tasks"], ["bl", "research"], ["br", "email"]].map(([at, to]) =>
    [at, h("button", { type: "button", class: `fact ${at}`, onclick: () => go(to) })]));
  const talk = h("button", { type: "button", class: "middle", "aria-label": "Talk to Homebase", onclick: () => (S.voice.on ? call("voiceTalk") : go("settings")) }, time, state);
  const beam = S.hud.hologram && !!hologram;
  if (beam) talk.replaceChildren($holo);
  const around = h("div", { class: beam ? "around projected" : "around" }, talk, Object.values(facts));

  const add = h("input", { type: "text", class: "fill", placeholder: "Add a task for today", "aria-label": "Add a task for today",
    onkeydown: async (e) => {
      if (e.key === "Enter" && add.value.trim() && (await tryCall("addForToday", add.value)).ok) add.value = "";
    } });
  const tasks = h("div", { class: "list" });
  const other = h("section");
  const today = h("aside", { class: "today" }, h("section", {}, h("h2", {}, "Today"), tasks, h("div", { class: "row after" }, add)), other);

  const top = h("div", { class: "top" });
  const chat = chatPane(() => S.hasKey
    ? starter("The main agent runs the three helpers. Tell it what you need, and it hands out the work and brings back the results.",
      ["What should I do first today?", "Look into something I came across today", "Give me ideas to improve this app"], write)
    : h("div", { class: "starter" }, needsKey()));
  const write = composer("Ask for anything", async (text) => (await tryCall("send", text)).ok);
  // Asks about what is in front of the person: with their own question if they typed one.
  const look = (kind, name) => h("button", { type: "button", class: "btn quiet look", title: name, "aria-label": name, onclick: async () => {
    if (!S.senses[kind]) return go("settings", { at: "senses" });
    const box = write.querySelector("textarea");
    const said = box.value.trim();
    if ((await tryCall("send", said ? `${name} and answer this: ${said}` : `${name} and tell me what you see.`)).ok) box.value = "";
  } }, icon(kind, 20));
  $view.append(h("div", { class: "home" }, h("div", { class: "side" }, around, today), h("div", { class: "talk" }, top, chat.el), h("div", { class: "command looks" }, write, look("screen", "Look at my screen"), look("camera", "Look through my camera"))));

  const fact = (el, big, small, warn = false) => {
    el.replaceChildren(h("b", {}, big), small);
    el.classList.toggle("warn", !!warn);
  };
  const drawFacts = (open) => {
    const next = S.events.find((e) => e.day === localDay() && e.end > Date.now());
    if (!S.accounts.calendars.length) fact(facts.tl, "Calendar", "Not linked yet");
    else if (next) fact(facts.tl, next.title, next.allDay ? "All day" : showTime(next.start));
    else fact(facts.tl, "Free", "for the rest of today");

    const late = open.filter((t) => t.due && t.due < localDay()).length;
    fact(facts.tr, open.length ? `${open.length} open` : "All done", late ? `${late} late` : open.length === 1 ? "task" : "tasks", late);

    const busy = S.jobs.filter((j) => j.status === "running");
    const stuck = S.jobs.find((j) => ["failed", "paused"].includes(j.status));
    if (busy.length) fact(facts.bl, `${busy.length} working`, busy.at(-1).title);
    else if (stuck) fact(facts.bl, "Needs you", stuck.title, true);
    else fact(facts.bl, "Helpers", "Nothing running");

    const unread = S.accounts.mail.reduce((n, m) => n + m.messages.filter((x) => x.unread).length, 0);
    if (S.accounts.mail.length) fact(facts.br, `${unread} unread`, "in your inbox");
    else fact(facts.br, "Email", "Not linked yet");
  };

  refresh = () => {
    const now = new Date();
    const hour = now.getHours();
    const hello = hour < 5 ? "Hello" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
    const date = now.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
    top.replaceChildren(h("h1", {}, hello), h("p", {}, beam ? `${date}, ${showTime(now)}` : date), foodLine());
    time.textContent = showTime(now);
    state.textContent = S.voice.on ? VOICE_WORDS[S.voice.state] : "";
    if (beam !== (S.hud.hologram && !!hologram)) return go("home");
    chat.update();

    const open = S.tasks.filter((t) => !t.done).sort(byDue);
    drawFacts(open);
    const due = open.filter((t) => t.due && t.due <= localDay());
    const rest = open.length - Math.min(due.length, 5);
    tasks.replaceChildren(...(due.length ? due.slice(0, 5).map(taskRow) : [h("p", { class: "muted" }, S.tasks.some((t) => t.done && t.due === localDay()) ? "Everything for today is done." : "Nothing due today.")]),
      ...(rest ? [btn(due.length > 5 ? `${rest} more` : `${rest} for later or without a date`, () => go("tasks"), "quiet")] : []));
    const w = S.spanish.words.find((x) => !x.known);
    other.replaceChildren(...(w ? [h("div", { class: "row" }, hearButton(w.es),
      h("div", { class: "fill" }, h("div", { lang: "es" }, w.es), h("div", { class: "muted small" }, w.en)), btn("Practice", () => go("spanish"), "quiet"))] : []));
  };
  refresh();
  if (beam) hologram.run();
  write.querySelector("textarea").focus();
}
