"use strict";
// The Change app tab: type what you want different. Loaded before app.js, whose helpers it uses.

let changeMode = "now"; // or "build", for the project chat

function viewChange() {
  const modes = h("div", { class: "modes", role: "group", "aria-label": "Kind of change" });
  const body = h("div", { class: "change-body" });
  $view.append(h("div", { class: "change" }, h("header", { class: "row between wrap" }, h("h1", {}, tabName("build")), modes), body));
  let update = () => {};

  const quick = () => {
    const chat = chatPane(() => starter("Tell me what you want different about Homebase, in your own words.",
      ["Make the text bigger", "Make it red", "Hide the social tab", "Add a new tab called Workout plan", "Move Spanish to the top"], write));
    const write = composer("What should change?", async (text) => (await tryCall("askChange", text)).ok);
    const undo = btn("Undo last change", () => call("designUndo"), "quiet");
    body.replaceChildren(h("p", { class: "muted" }, "Colors, text, tabs, layout and your own pages change right here. Say it out loud if you like."), ...chat.el,
      h("div", { class: "command" }, write), h("div", { class: "row" }, undo, btn("More in Settings", () => go("settings"), "quiet")));
    update = () => {
      undo.disabled = !S.design.canUndo;
      chat.update();
    };
    update();
    write.querySelector("textarea").focus();
  };
  const build = () => {
    update = () => {};
    if (!S.project) {
      const link = h("input", { type: "text", class: "fill", placeholder: "https://claude.ai/", "aria-label": "Link to your Claude project" });
      return body.replaceChildren(h("form", { class: "notice stack", onsubmit: async (e) => {
        e.preventDefault();
        if (!link.value.trim() || !(await tryCall("setProject", link.value)).ok) return;
        S = await api.call("state");
        draw();
      } }, h("h2", {}, "Connect the project where Homebase is built"),
      h("p", { class: "muted" }, "New features are written in your Claude project. Open that project in your browser, copy its address, and paste it here. You can then type to it without leaving Homebase."),
      h("div", { class: "row" }, link, h("button", { class: "btn primary" }, "Connect"))));
    }
    body.replaceChildren(
      h("div", { class: "row between wrap" }, h("p", { class: "muted" }, "This is your Claude project. Ask for new features here, the same way you do in Claude. They arrive as an update to install."),
        h("div", { class: "row" }, btn("Reload", () => { claudeProblem = null; draw(); call("reloadClaude", "project"); }, "quiet"), btn("Use another project", async () => {
          await call("setProject", null);
          S = await api.call("state");
          draw();
        }, "quiet"))),
      h("div", { id: "claude-page" }, h("p", { class: "muted" }, "Opening your project")));
  };
  const draw = () => {
    modes.replaceChildren(...[["now", "Change it now"], ["build", "Build something new"]].map(([id, name]) =>
      h("button", { type: "button", "aria-pressed": String(changeMode === id), onclick: () => { changeMode = id; claudeProblem = null; draw(); } }, name)));
    (changeMode === "now" ? quick : build)();
    showClaude();
  };
  refresh = () => update();
  draw();
}
