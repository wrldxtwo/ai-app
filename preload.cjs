const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("homebase", {
  call: async (action, ...args) => {
    const r = await ipcRenderer.invoke("homebase", action, args);
    if (r.error) throw new Error(r.error);
    return r.value;
  },
  onState: (fn) => ipcRenderer.on("state", (_e, s) => fn(s)),
  onDelta: (fn) => ipcRenderer.on("delta", (_e, d) => fn(d)),
  onStats: (fn) => ipcRenderer.on("stats", (_e, s) => fn(s)),
  onClaudeProblem: (fn) => ipcRenderer.on("claude-problem", (_e, text) => fn(text)),
  onOpen: (fn) => ipcRenderer.on("open-tab", (_e, tab) => fn(tab)),
});
