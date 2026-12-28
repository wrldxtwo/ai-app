"use strict";
// A tab of the person's own. Loaded before app.js, whose helpers it uses.

function viewPage(ask) {
  const id = tab;
  const body = h("section");
  const tools = h("div", { class: "row after" });
  let editing = !!ask?.edit;
  let shown = null;
  $view.append(page("", null, body, tools));
  refresh = () => {
    const p = S.design.pages.find((x) => x.id === id);
    const key = JSON.stringify([p, editing]);
    if (!p || key === shown || (editing && shown)) return; // never replaces text that is being written
    shown = key;
    if (!editing) {
      body.replaceChildren(p.text ? md(p.text) : h("p", { class: "empty" }, "Nothing here yet. Press Edit to write, or ask the main agent to fill it in."));
      tools.replaceChildren(btn("Edit", () => { editing = true; shown = null; refresh(); }), confirmBtn("Delete page", "Delete it?", () => call("removePage", id)));
      return;
    }
    const text = h("textarea", { class: "page-text", "aria-label": "Page text", value: p.text });
    const done = () => { editing = false; shown = null; refresh(); };
    body.replaceChildren(text, h("p", { class: "muted small after" }, "Start a line with # for a heading or - for a list."));
    tools.replaceChildren(btn("Save", async () => {
      if (!(await tryCall("savePage", { id, text: text.value })).ok) return;
      S = await api.call("state");
      done();
    }, "primary"), btn("Cancel", done, "quiet"));
    text.focus();
  };
  refresh();
}
