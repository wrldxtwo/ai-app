"use strict";
// The Spanish tab. Loaded before app.js, whose helpers it uses.

/** Says something in Spanish. The first time, this also downloads the voice. */
function speak(text, slow = false) {
  const v = S.voice.voices.find((x) => x.id === S.voice.spanish);
  if (!v.here && !S.voice.progress) toast(`Getting the Spanish voice first. It's ${megabytes(v.size)} and only happens once.`);
  return call("pronounce", text, slow);
}
const hearButton = (text) => h("button", { type: "button", class: "hear", title: "Hear it", "aria-label": `Hear “${text}”`, onclick: () => speak(text) }, icon("play", 14));

function viewSpanish(ask) {
  let quiz = false;
  let current = ask?.word ?? null;
  let shown = false; // the meaning, during a quiz
  const stage = h("section", { class: "stage" });
  const tools = h("div", { class: "row between wrap" });
  const list = h("section");
  const known = h("section");
  $view.append(h("div", { class: "page" }, h("h1", { class: "unseen" }, "Spanish"), stage, tools, list, known));

  const show = (es) => {
    current = es;
    shown = false;
    refresh();
    $view.scrollTop = 0;
  };
  const row = (w) => h("div", { class: `word${w.known ? " known" : ""}` },
    hearButton(w.es),
    h("button", { type: "button", class: "es", lang: "es", onclick: () => show(w.es) }, w.es),
    h("span", { class: "muted" }, quiz && !w.known ? "" : w.en),
    btn(w.known ? "Practice again" : "I know this", () => call("spanishKnown", w.es, !w.known), "quiet"));
  /** Each word of the example can be heard by itself. */
  const example = (text) => text.split(/(\s+)/).map((t) =>
    /\p{L}/u.test(t) ? h("button", { type: "button", title: "Hear this word", onclick: () => speak(t.replace(/[^\p{L}\p{N}]/gu, "")) }, t) : t);

  const drawStage = (w, learning) => {
    if (!w) return stage.replaceChildren(h("p", { class: "empty" }, "No words yet. Press New words now to start."));
    const next = () => {
      const to = learning[(learning.findIndex((x) => x.es === w.es) + 1) % learning.length];
      if (!to) return;
      show(to.es);
      speak(to.es);
    };
    const hide = quiz && !shown;
    stage.replaceChildren(
      h("div", { class: "es", lang: "es" }, w.es),
      hide ? h("div", { class: "en" }, btn("Show meaning", () => { shown = true; refresh(); })) : h("div", { class: "en" }, w.en),
      h("div", { class: "example", lang: "es" }, example(w.example)),
      hide ? "" : h("div", { class: "muted" }, w.exampleEn),
      h("div", { class: "row wrap" },
        btn("Hear it", () => speak(w.es), "primary"),
        btn("Slowly", () => speak(w.es, true)),
        btn("Hear the sentence", () => speak(w.example)),
        btn("Next word", next),
        !w.known && btn("I know this", async () => {
          await call("spanishKnown", w.es, true);
          if (learning.length > 1) next();
        }, "quiet")));
  };

  refresh = () => {
    const s = S.spanish;
    const v = S.voice;
    const learning = s.words.filter((w) => !w.known);
    const w = s.words.find((x) => x.es === current) ?? learning[0];
    current = w?.es ?? null;
    drawStage(w, learning);
    tools.replaceChildren(
      h("div", { class: "row wrap" },
        h("select", { "aria-label": "Spanish voice", onchange: async (e) => {
          const r = await tryCall("voiceSet", { spanish: e.target.value });
          if (r.ok && w) speak(w.es);
        } }, v.voices.map((x) => h("option", { value: x.id, selected: x.id === v.spanish }, x.here ? x.name : `${x.name} (${megabytes(x.size)})`))),
        btn(quiz ? "Show meanings" : "Quiz me", () => { quiz = !quiz; shown = false; refresh(); })),
      h("div", { class: "row wrap" },
        h("label", { class: "switch muted" }, h("input", { type: "checkbox", checked: s.on, onchange: (e) => call("spanishSettings", { on: e.target.checked }) }), "New words every"),
        h("select", { "aria-label": "How often", onchange: (e) => call("spanishSettings", { hours: Number(e.target.value) }) },
          [1, 2, 3, 4, 6].map((n) => h("option", { value: n, selected: n === s.hours }, `${n} ${n === 1 ? "hour" : "hours"}`))),
        btn("New words now", () => call("moreSpanish"), "", { disabled: s.busy })));
    list.replaceChildren(h("h2", {}, `Learning (${learning.length})`),
      ...(learning.length ? learning.map(row) : [h("p", { class: "empty" }, "You know everything here. Press New words now for more.")]));
    const done = s.words.filter((x) => x.known);
    known.replaceChildren(...(done.length ? [h("h2", {}, `Words you know (${done.length})`), ...done.map(row)] : []));
  };
  refresh();
}
