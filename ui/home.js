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
      if (atEnd && S.chat.length) chat.scrollTop = chat.scrollHeight;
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
  const talk = h("button", { type: "button", class: "middle", "aria-label": "Talk to Homebase", onclick: () => (S.voice.on ? call("voiceTalk") : go("settings")) }, time, state);
  const beam = S.hud.hologram && !!hologram;
  if (beam) talk.replaceChildren($holo);
  const around = h("div", { class: beam ? "around projected" : "around" }, talk);
  const helpers = h("button", { type: "button", class: "helpers", onclick: () => go(S.jobs.findLast((j) => ["running", "failed", "paused"].includes(j.status))?.agent ?? "research") });

  const top = h("header", { class: "top" });
  const dash = dashboard();
  const chat = chatPane(() => S.hasKey
    ? starter("Ask about anything here, or hand out work. The main agent runs the three helpers.",
      ["What should I do first today?", "Look into something I came across today"], write)
    : h("div", { class: "starter" }, needsKey()));
  const write = composer("Ask for anything", async (text) => (await tryCall("send", text)).ok);
  // Asks about what is in front of the person: with their own question if they typed one.
  const look = (kind, name) => h("button", { type: "button", class: "btn quiet look", title: name, "aria-label": name, onclick: async () => {
    if (!S.senses[kind]) return go("settings", { at: "senses" });
    const box = write.querySelector("textarea");
    const said = box.value.trim();
    if ((await tryCall("send", said ? `${name} and answer this: ${said}` : `${name} and tell me what you see.`)).ok) box.value = "";
  } }, icon(kind, 20));
  $view.append(h("div", { class: "home" }, h("div", { class: "dash" }, top, dash.el), h("div", { class: "talk" }, around, helpers, chat.el), h("div", { class: "command looks" }, write, look("screen", "Look at my screen"), look("camera", "Look through my camera"))));

  refresh = () => {
    const now = new Date();
    const hour = now.getHours();
    const hello = hour < 5 ? "Hello" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
    const report = S.center.report;
    const old = report && Date.now() - report.at > 26 * 36e5;
    top.replaceChildren(
      h("div", { class: "row between" }, h("h1", {}, hello), h("p", { class: "clock" }, `${now.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}, ${showTime(now)}`)),
      h("p", { class: "brief" }, report?.brief || "Your first business report hasn't arrived yet. Until then, this screen shows what is linked in Homebase itself."),
      h("p", { class: `muted small${old ? " old" : ""}` }, [report && `${report.business ? `${report.business}. ` : ""}Reported ${ago(report.at)}.${old ? " A newer one hasn't arrived." : ""}`, S.center.problem, report?.note].filter(Boolean).join(" ")));
    time.textContent = showTime(now);
    state.textContent = S.voice.on ? VOICE_WORDS[S.voice.state] : "";
    if (beam !== (S.hud.hologram && !!hologram)) return go("home");
    const busy = S.jobs.filter((j) => j.status === "running");
    const stuck = S.jobs.find((j) => ["failed", "paused"].includes(j.status));
    helpers.replaceChildren(h("span", { class: `dot ${busy.length ? "running" : stuck ? "failed" : ""}` }),
      busy.length ? `${busy.length} working: ${busy.at(-1).title}` : stuck ? `Needs you: ${stuck.title}` : "Helpers are standing by");
    chat.update();
    dash.update();
  };
  refresh();
  if (beam) hologram.run();
  write.querySelector("textarea").focus();
}
