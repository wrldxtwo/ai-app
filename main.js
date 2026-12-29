import { app, BrowserWindow, desktopCapturer, WebContentsView, Menu, Notification, Tray, dialog, globalShortcut, ipcMain, nativeImage, nativeTheme, protocol, safeStorage, screen, session, shell, utilityProcess } from "electron";
import Anthropic from "@anthropic-ai/sdk";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Store } from "./lib/store.js";
import { AGENTS, Hub, MODELS } from "./lib/hub.js";
import { VideoLibrary } from "./lib/media.js";
import { SpanishBot, generateWords } from "./lib/spanish.js";
import { Accounts } from "./lib/accounts.js";
import { serviceFor } from "./lib/mail.js";
import { PcStats } from "./lib/stats.js";
import { HUD_DEFAULTS, THEMES, clampSize, place, placePanel, stretch } from "./lib/hud-place.js";
import { GLASS_CSS, glass } from "./lib/claude-look.js";
import { Commands, dueIn } from "./lib/commands.js";
import { Design } from "./lib/design.js";
import { ClaudeCode } from "./lib/claude-code.js";
import { OpenJarvis } from "./lib/open-jarvis.js";
import { Food } from "./lib/food.js";
import { Center } from "./lib/center.js";
import { AgentError, explain } from "./lib/loop.js";
import { HeldKey } from "./lib/hold.js";
import { copyCard, findCards, readCard } from "./lib/offload.js";
import { Skills } from "./lib/skills.js";
import { Senses } from "./lib/senses.js";
import { NAMES, Voice } from "./lib/voice.js";
import { DEFAULT_SPANISH, ENGLISH, TALK, VOICES, VoicePack } from "./lib/voice-pack.js";
import { BANK_SITE, claimSetupCode } from "./lib/bank.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const BANK_EVERY = 12 * 3600e3;

let win = null; // the panel that shows one tab
/** claude.ai pages shown over the panel: `claude` on its own tab, `project` where changes to Homebase are built. */
const pages = {};
let hud = null; // the ring, or the small orb
let hudMode = "ring";
let openTab = "home";
let dragTimer = null;
let stretchTimer = null;
let beforeFill = null; // panel bounds to go back to after filling the screen
let stats;
let tray = null;
let hub, store, videos, spanish, accounts, design;
let pack, voice, commands, senses, skills, code, jarvis, food, center;
let codeState = { installed: false, signedIn: false };
let jarvisState = { installed: false, ready: false, starting: false, models: [], model: null, problem: null };
let pcNow = null; // latest reading of this computer
let quitting = false;
let pushTimer = null;

protocol.registerSchemesAsPrivileged([
  { scheme: "media", privileges: { secure: true, supportFetchAPI: true, stream: true } },
]);
// A test run has its own id. With the same one, Windows can list it in the Start menu in place of the installed app.
const APP_ID = app.isPackaged ? "app.homebase.desktop" : "app.homebase.desktop.dev";
app.setAppUserModelId(APP_ID);

if (!app.requestSingleInstanceLock()) app.quit();
else {
  // Clicking the taskbar icon, or one of the choices in its right-click menu, starts a second copy that hands over to this one.
  app.on("second-instance", (_e, argv) => fromTaskbar(argv));
  app.whenReady().then(start);
}

// ---------- secrets, encrypted by Windows for this user account ----------

function saveSecret(name, value) {
  if (!safeStorage.isEncryptionAvailable())
    throw new Error("Windows cannot encrypt this right now, so it was not saved.");
  store.save(`secret-${name}`, safeStorage.encryptString(value).toString("base64"));
  store.flush();
}

function readSecret(name) {
  const saved = store.load(`secret-${name}`, null);
  if (!saved) return null;
  try {
    return safeStorage.decryptString(Buffer.from(saved, "base64"));
  } catch {
    return null; // saved by another Windows account
  }
}

const secrets = {};
const secret = (name) => (secrets[name] ??= readSecret(name));
function setSecret(name, value) {
  if (value) saveSecret(name, value);
  else store.remove(`secret-${name}`);
  secrets[name] = value;
}

const thinksWithCode = () => hub.settings.brain === "code";
const thinksHere = () => hub.settings.brain === "jarvis";
const canThink = () => (thinksHere() ? jarvisState.ready : thinksWithCode() ? codeState.signedIn : !!secret("claude"));

async function checkCode() {
  codeState = await code.status();
  pushState();
}

/** Also starts OpenJarvis, which can take a minute the first time. */
async function checkJarvis() {
  jarvisState = { ...jarvisState, starting: true, problem: null };
  pushState();
  jarvisState = { ...(await jarvis.status()), starting: false };
  pushState();
}

/** What the agents think with: OpenJarvis on this computer, the person's own Claude Code, or their API key. All are used the same way by lib/hub.js. */
function getClient() {
  if (thinksHere()) return jarvis;
  if (thinksWithCode()) return code;
  const apiKey = secret("claude");
  if (!apiKey) throw new AgentError("Connect Claude first, in Settings under Agents: your own Claude Code, or an API key. OpenJarvis works there too.");
  return new Anthropic({ apiKey });
}

// ---------- state ----------

function broadcast(channel, data) {
  for (const w of [win, hud]) if (w && !w.isDestroyed()) w.webContents.send(channel, data);
}

function pushState() {
  pushTimer ??= setTimeout(() => {
    pushTimer = null;
    broadcast("state", fullState());
  }, 80);
}

function fullState() {
  return {
    ...hub.snapshot(),
    spanish: spanish.view(),
    hasKey: canThink(),
    apiKey: !!secret("claude"),
    code: codeState,
    jarvis: jarvisState,
    skills: skills.list(),
    food: food.view(),
    center: center.view(),
    moneyNow: moneyNow(),
    bankLinked: !!secret("bank"),
    accounts: accounts.view(),
    events: accounts.events(),
    opensAtStartup: app.getLoginItemSettings().openAtLogin,
    videoFolders: videoFolders(),
    voice: voiceView(),
    design: design.view(),
    senses: senses.view(),
    project: projectUrl(),
    version: app.getVersion(),
    hud: { ...hudSettings(), mode: hudMode, openTab: win?.isVisible() ? openTab : null, themes: THEMES },
  };
}

/** This month's spending for Home, or null until a bank or a statement is there. */
function moneyNow() {
  if (!hub.money.transactions.length) return null;
  const { month, spent, income } = hub.moneyView();
  return { month, spent, income };
}

function videoFolders() {
  if (hub.settings.videoFolders) return hub.settings.videoFolders;
  const bundled = path.join(process.resourcesPath, "videos");
  return [bundled, path.join(app.getPath("downloads"), "ai"), app.getPath("videos")].filter((f) => fs.existsSync(f));
}

function notify(title, body, tab) {
  if (!Notification.isSupported() || (win?.isVisible() && win.isFocused())) return;
  const n = new Notification({ title, body });
  n.on("click", () => showWindow(tab));
  n.show();
}

async function syncBank() {
  const access = secret("bank");
  if (!access) throw new Error("No bank is linked.");
  return hub.syncBank(access);
}

function everyMinute() {
  center.check();
  accounts.tick();
  spanish.tick();
  hub.runDaily();
  if (secret("bank") && Date.now() - hub.money.bankAt > BANK_EVERY) syncBank().catch(() => {});
}

// ---------- what the window may ask for ----------

const actions = {
  state: () => fullState(),

  openTab: (tab) => showWindow(String(tab)),
  tabShown: (tab) => {
    openTab = String(tab);
    watchPc();
    pushState();
  },
  panel: (what) => {
    if (what === "close") win.close();
    if (what === "min") win.minimize();
    if (what === "max") fillScreen();
  },
  stretch: (edge) => stretchPanel(edge && String(edge)),
  hudMode: (m) => setHudMode(m === "orb" ? "orb" : "ring"),
  hudSet: (patch) => changeHud(patch),
  hudReset: () => changeHud({ pos: null }),
  hudDrag: (on) => dragHud(!!on),
  hudThrough: (on) => {
    // Only Windows and macOS keep reporting the mouse to a window that ignores clicks.
    if (process.platform !== "linux") hud.setIgnoreMouseEvents(!!on, { forward: true });
  },
  hudMenu: () => hudMenu().popup({ window: hud }),

  design: (patch) => void design.change(patch),
  designUndo: () => design.undo(),
  designReset: () => design.reset(),
  savePage: (page) => design.savePage(page).id,
  removePage: (id) => design.removePage(id),
  /** A change the person typed. Simple ones happen at once; the main agent works out the rest. */
  askChange: async (text) => {
    const known = commands.find(String(text)) || commands.own(String(text));
    if (!known) return void hub.send(String(text));
    const { say } = await commands.run(String(text));
    hub.say("you", String(text));
    hub.say("main", typeof say === "string" && say ? say : "Done.");
    if (typeof say === "string" && say && voice.on && voiceSettings().aloud) voice.say(say);
    hub.changed();
  },

  addTask: (text, due) => hub.addTask(String(text), due),
  answerAsk: (id, said) => center.answer(id, said),
  unanswerAsk: (id) => center.unanswer(id),
  /** From Home, where a task without a day is meant for today. */
  addForToday: (said) => {
    const now = new Date();
    const { text, due } = dueIn(String(said), now);
    return hub.addTask(text || String(said), due ?? dueIn("x today", now).due);
  },
  eat: async ({ picture = null, text = "" }) => {
    let image = null;
    if (picture === "camera") image = (await senses.look("camera")).image;
    else if (picture) {
      if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(picture) || picture.length > 8e6) throw new Error("That picture can't be used.");
      image = picture.slice(picture.indexOf(",") + 1);
    }
    try {
      return (await food.estimate({ image, text })).length;
    } catch (err) {
      throw new Error(explain(err));
    }
  },
  foodAdd: (f) => food.add({ ...f, guess: false }).id,
  foodUpdate: (id, patch) => food.update(id, patch).id,
  foodRemove: (id) => food.remove(id),
  foodGoals: (g) => food.setGoals(g),
  updateTask: (id, patch) => hub.updateTask(id, patch),
  removeTask: (id) => hub.removeTask(id),

  send: (text) => (commands.own(String(text)) ? actions.askChange(text) : hub.send(String(text))),
  setBrain: (which) => {
    hub.settings.brain = ["code", "jarvis"].includes(which) ? which : "key";
    hub.changed();
    if (thinksHere()) return checkJarvis();
    // Lets go of the memory the model was using, unless a helper is still thinking with it.
    if (!hub.mainAbort && !hub.live.size) jarvis.close();
    return checkCode();
  },
  checkJarvis: () => checkJarvis(),
  setJarvisModel: (model) => {
    if (!jarvisState.models.includes(model)) throw new Error("That model is not on this computer.");
    hub.settings.jarvisModel = model;
    jarvisState = { ...jarvisState, model };
    hub.changed();
  },
  openJarvisSite: () => shell.openExternal("https://open-jarvis.github.io/OpenJarvis/getting-started/install/"),
  checkCode: () => checkCode(),
  openCodeSite: () => shell.openExternal("https://code.claude.com/docs/en/setup"),
  saveSkill: (s) => skills.save(s).id,
  removeSkill: (id) => skills.remove(id),
  stopMain: () => hub.stopMain(),
  retryMain: () => hub.retryMain(),

  askAgent: (agent, text) => hub.askAgent(agent, String(text)),
  runNow: (agent) => hub.askAgent(agent, AGENTS[agent].daily),
  stopJob: (id) => hub.stopJob(id),
  resumeJob: (id) => hub.resumeJob(id),
  removeJob: (id) => hub.removeJob(id),
  openJobFolder: async (id) => {
    const problem = await shell.openPath(hub.jobFolder(id));
    if (problem) throw new Error("That folder could not be opened. It may have been moved or deleted.");
  },
  setDaily: (agent, on) => {
    hub.settings.daily = { ...hub.settings.daily, [agent]: !!on };
    hub.changed();
    if (on) hub.runDaily();
  },

  videos: () => videos.scan(videoFolders()),
  openVideo: async (id) => {
    const file = videos.pathOf(id);
    const problem = file ? await shell.openPath(file) : "missing";
    if (problem) throw new Error("That video could not be opened. It may have been moved or deleted.");
  },
  addVideoFolder: async () => {
    const r = await dialog.showOpenDialog(win, { properties: ["openDirectory"], title: "Choose a folder with videos" });
    if (r.canceled) return;
    hub.settings.videoFolders = [...new Set([...videoFolders(), ...r.filePaths])];
    hub.changed();
  },
  removeVideoFolder: (folder) => {
    hub.settings.videoFolders = videoFolders().filter((f) => f !== folder);
    hub.changed();
  },
  addLink: (title, url) => {
    let u;
    try {
      u = new URL(String(url).trim());
    } catch {
      throw new Error("Paste the full link, starting with https://");
    }
    if (u.protocol !== "https:") throw new Error("Paste the full link, starting with https://");
    hub.links.unshift({ id: `l${Date.now()}`, title: String(title).trim() || u.hostname + u.pathname, url: u.href });
    hub.changed();
  },
  removeLink: (id) => {
    hub.links = hub.links.filter((l) => l.id !== id);
    hub.changed();
  },
  openLink: (id) => {
    const link = hub.links.find((l) => l.id === id);
    if (link) openWebVideo(link);
  },

  addCalendar: (name, link) => accounts.addCalendar(name, link),
  addMail: (address, password) => accounts.addMail(address, password),
  linkSocial: (key) => accounts.linkSocial(key),
  removeAccount: (kind, id) => accounts.remove(kind, id),
  refreshAccounts: () => accounts.tick(Date.now(), true),
  readMail: (id, uid) => accounts.message(id, uid),
  openPasswordPage: (address) => shell.openExternal(serviceFor(address).passwords),
  allowAccounts: (on) => {
    hub.settings.accountsConsent = !!on;
    hub.changed();
  },

  money: (month) => hub.moneyView(month),
  allowMoney: (on) => {
    hub.settings.moneyConsent = !!on;
    hub.changed();
  },
  importStatements: async () => {
    const r = await dialog.showOpenDialog(win, {
      properties: ["openFile", "multiSelections"],
      title: "Choose statement files",
      filters: [{ name: "Bank statements (CSV)", extensions: ["csv"] }],
    });
    if (r.canceled) return [];
    return r.filePaths.map((f) => {
      const source = path.basename(f);
      try {
        return hub.importStatement(fs.readFileSync(f, "utf8"), source);
      } catch (err) {
        return { source, error: err.message };
      }
    });
  },
  setBudget: (category, amount) => hub.setBudget(category, Number(amount) || 0),
  setCategory: (contains, category) => hub.setCategory(contains, category),
  flipStatement: (source) => hub.flipStatement(source),
  removeStatement: (source) => hub.removeStatement(source),
  openBankSite: () => shell.openExternal(BANK_SITE),
  linkBank: async (code) => {
    // The code works once, so the link is saved before anything else can fail.
    setSecret("bank", await claimSetupCode(String(code)));
    pushState();
    return syncBank();
  },
  syncBank: () => syncBank(),
  unlinkBank: () => {
    setSecret("bank", null);
    hub.forgetBank();
  },

  voiceSet: (patch) => changeVoice(patch),
  voiceTalk: () => (voice.on ? voice.attend() : showWindow("settings", { at: "voice" })),
  voiceHush: () => voice.hush(),
  voicePlayed: (id) => voice.played(id),
  micProblem: () => {
    changeVoice({ on: false });
    voiceProblem = "Homebase can't use the microphone. Plug one in, or allow it in Windows under Settings, Privacy & security, Microphone. Then turn voice on again.";
    pushState();
  },
  pronounce: async (text, slow) => {
    const { spanish: id } = voiceSettings();
    await pack.ensure([id]);
    voice.hush();
    voice.say([{ lang: "es", text: String(text).slice(0, 400), speed: slow ? 0.6 : 0.9 }]);
  },

  sensesSet: (patch) => {
    senses.set(patch);
    return tuneIn();
  },
  photo: (id, url) => photos.get(id)?.(typeof url === "string" ? url : null),
  pcSoundOpen: (on) => {
    senses.hearing = !!on && senses.allowed("sound");
    if (!on && senses.allowed("sound")) {
      senses.set({ sound: false });
      senses.problem = "Homebase could not listen to this computer's sound. Check that a speaker or headphones are connected, then turn it on again.";
      tuneIn();
    }
    pushState();
  },

  moreSpanish: () => spanish.more(),
  spanishKnown: (es, known) => spanish.setKnown(es, !!known),
  spanishSettings: (s) => spanish.configure(s),

  saveKey: async (key) => {
    const apiKey = String(key).trim();
    try {
      await new Anthropic({ apiKey, maxRetries: 1 }).models.list({ limit: 1 });
    } catch (err) {
      if (err instanceof Anthropic.AuthenticationError)
        throw new Error("Claude did not accept that key. Copy the whole key and try again.");
      throw new Error("The key could not be checked. Make sure you are online and try again.");
    }
    setSecret("claude", apiKey);
    pushState();
  },
  forgetKey: () => {
    setSecret("claude", null);
    pushState();
  },
  openKeySite: () => shell.openExternal("https://platform.claude.com/settings/keys"),
  setModel: (which, model) => {
    if (!["mainModel", "helperModel"].includes(which) || !MODELS.includes(model)) throw new Error("Unknown model.");
    hub.settings[which] = model;
    hub.changed();
  },
  setStartup: (on) => {
    setStartup(!!on);
    pushState();
  },
  claudePage: (box, which) => placeClaude(box, which === "project" ? "project" : "claude"),
  reloadClaude: (which = "claude") => pages[which]?.webContents.loadURL(homeOf(which)).catch(() => {}),
  /** The Claude project where bigger changes to Homebase are built. */
  setProject: (link) => {
    const url = link ? String(link).trim() : null;
    if (url && !/^https:\/\/claude\.ai\/\S+$/.test(url)) throw new Error("Paste the full link to the project, starting with https://claude.ai/");
    hub.settings.projectUrl = url;
    hub.changed();
    if (url) pages.project?.webContents.loadURL(url).catch(() => {});
  },
  openWeb: (url) => {
    if (/^https:\/\//i.test(url)) return shell.openExternal(url);
  },
};

ipcMain.handle("homebase", async (event, action, args) => {
  if (![win?.webContents, hud?.webContents].includes(event.sender) || !Object.hasOwn(actions, action)) return { error: "Not allowed." };
  try {
    return { value: await actions[action](...args) };
  } catch (err) {
    return { error: err.message };
  }
});

// ---------- voice ----------

const TALK_KEYS = "Control+Shift+Space";
let engine = null; // the process that listens and speaks
let opened = null; // resolves once it can hear
let voiceProblem = null;
let turningOn = false;
const HOLD_KEYS = ["F6", "F7", "F8", "F9", "F10", "Insert", "F13", "F19"];
let holdProblem = null;
let holding = null; // the key taken from Windows
let letGo = [];
const held = new HeldKey({
  down: () => {
    letGo.forEach(clearTimeout);
    voice.hold();
  },
  up: (kept) => {
    // The last sounds are still on their way from the microphone. The second timer is for when the speech part gives no answer.
    letGo = [setTimeout(() => voice.release(kept), kept ? 250 : 0), ...(kept ? [setTimeout(() => voice.flushed(), 6000)] : [])];
  },
});
/** Takes the talk key while voice is on, and gives it back to other programs when it is off. */
function takeKey() {
  if (holding) globalShortcut.unregister(holding);
  holding = null;
  holdProblem = null;
  const key = voiceSettings().holdKey;
  if (!voice.on || !HOLD_KEYS.includes(key)) return;
  if (globalShortcut.register(key, () => held.press())) holding = key;
  else holdProblem = `Another program is using ${key}. Pick a different key.`;
}

const voiceSettings = () => ({ on: false, name: "jarvis", spanish: DEFAULT_SPANISH, greet: true, aloud: false, holdKey: "F9", ...hub.settings.voice });
const voiceView = () => ({
  ...voice.view(),
  name: voiceSettings().name,
  names: Object.keys(NAMES),
  spanish: voiceSettings().spanish,
  greet: voiceSettings().greet,
  aloud: voiceSettings().aloud,
  holdKey: voiceSettings().holdKey,
  holdKeys: HOLD_KEYS,
  holdProblem,
  voices: VOICES.filter((v) => v.lang === "es").map((v) => ({ id: v.id, name: v.name, size: v.size, here: pack.has(v.id) })),
  toGet: pack.size([...TALK, voiceSettings().spanish]),
  toListen: pack.size(TALK),
  progress: pack.progress,
  starting: turningOn,
  problem: voiceProblem,
  keys: "Ctrl+Shift+Space",
});

function startEngine() {
  if (engine) return engine;
  const p = utilityProcess.fork(path.join(here, "voice-worker.js"), [], { serviceName: "Homebase voice" });
  p.on("message", (m) => {
    if (m.source === "pc") {
      if (m.type === "heard") senses.heard(m.text);
      return;
    }
    if (m.type === "flushed") voice.flushed();
    if (m.type === "speech") voice.speech(m.on);
    if (m.type === "heard") voice.hear(m.text);
    if (m.type === "audio") voice.audio(m);
    if (m.type === "done" && m.reply === "open") opened?.resolve();
    if (m.type === "problem") {
      console.error("Voice:", m.text);
      if (m.reply === "open") opened?.reject(new Error("The voice parts would not start. Restart Homebase and try again."));
      if (m.id) voice.played(m.id);
    }
  });
  p.on("exit", () => {
    if (engine !== p) return;
    engine = null;
    opened?.reject(new Error("Voice stopped unexpectedly. Turn it on again."));
    if (quitting) return;
    if (senses.allowed("sound")) {
      senses.set({ sound: false });
      senses.hearing = false;
      senses.problem = "Listening to the computer stopped unexpectedly. Turn it on again.";
      tuneIn();
    }
    voice.hush();
    if (voice.on) {
      changeVoice({ on: false });
      voiceProblem = "Voice stopped unexpectedly. Turn it on again.";
      pushState();
    }
  });
  return (engine = p);
}

/** Unpacking takes a few seconds, so it gets a process of its own. */
function unpackVoice(file, dir) {
  return new Promise((resolve, reject) => {
    const p = utilityProcess.fork(path.join(here, "voice-worker.js"), [], { serviceName: "Homebase unpacking" });
    p.on("message", (m) => {
      if (m.type === "done") resolve(undefined);
      else reject(new Error(m.text));
      p.kill();
    });
    p.on("exit", () => reject(new Error("It could not be unpacked. Try again.")));
    p.postMessage({ type: "unpack", file, dir, reply: "unpack" });
  });
}

function voiceFor(lang) {
  const id = lang === "es" ? voiceSettings().spanish : ENGLISH;
  if (!pack.has(id)) throw new Error("That voice is not here yet.");
  return { dir: pack.folder(id), model: pack.part(id).model };
}

async function changeVoice(patch) {
  const v = voiceSettings();
  if (Object.hasOwn(NAMES, patch.name)) v.name = patch.name;
  if (VOICES.some((x) => x.id === patch.spanish && x.lang === "es")) v.spanish = patch.spanish;
  for (const k of ["on", "greet", "aloud"]) if (typeof patch[k] === "boolean") v[k] = patch[k];
  if (patch.holdKey === null || HOLD_KEYS.includes(patch.holdKey)) v.holdKey = patch.holdKey;
  hub.settings.voice = v;
  if (patch.holdKey !== undefined) takeKey();
  hub.changed();
  if (patch.spanish) await pack.ensure([v.spanish]);
  if (patch.name && voice.on) voice.start(v.name);
  if (patch.on === true) await turnVoiceOn();
  if (patch.on === false) turnVoiceOff();
}

async function turnVoiceOn() {
  if (voice.on || turningOn) return;
  turningOn = true;
  voiceProblem = null;
  pushState();
  try {
    await pack.ensure([...TALK, voiceSettings().spanish]);
    if (!voiceSettings().on) return; // turned off again while downloading
    await new Promise((resolve, reject) => {
      opened = { resolve, reject };
      startEngine().postMessage({ type: "open", dir: pack.dir, source: "mic", reply: "open" });
    });
    if (!voiceSettings().on) return;
    voice.start(voiceSettings().name);
    globalShortcut.register(TALK_KEYS, () => voice.attend());
    takeKey();
  } catch (err) {
    voiceProblem = err.message;
    hub.settings.voice = { ...voiceSettings(), on: false };
    hub.changed();
  } finally {
    turningOn = false;
    pushState();
  }
}

function turnVoiceOff() {
  globalShortcut.unregister(TALK_KEYS);
  voice.stop();
  takeKey();
  engine?.postMessage({ type: "close", source: "mic" });
}

// ---------- camera cards ----------

let copying = false;
const gigabytes = (n) => (n < 1e9 ? `${Math.max(1, Math.round(n / 1e6))} megabytes` : `${(n / 1e9).toFixed(1).replace(".0", "")} gigabytes`);
const allCards = () => findCards().map(readCard);
function cardFound() {
  const cards = allCards();
  return cards.length ? { files: cards.reduce((n, c) => n + c.files.length, 0), size: gigabytes(cards.reduce((n, c) => n + c.size, 0)) } : null;
}
async function copyCards() {
  if (copying) return;
  copying = true;
  let text;
  try {
    const now = new Date();
    const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const folder = path.join(app.getPath("videos"), "Footage", day);
    const cards = allCards();
    fs.mkdirSync(folder, { recursive: true });
    const { bavail, bsize } = await fs.promises.statfs(folder);
    if (cards.reduce((n, c) => n + c.size, 0) > bavail * bsize) throw new Error("There isn't enough free space on this computer for the footage.");
    const sum = { copied: 0, already: 0, failed: [] };
    for (const c of cards) {
      const r = await copyCard(c, cards.length > 1 ? path.join(folder, `Card ${c.root[0]}`) : folder);
      sum.copied += r.copied;
      sum.already += r.already;
      sum.failed.push(...r.failed);
    }
    text = `${sum.copied} files copied to Videos, Footage, ${day}.${sum.already ? ` ${sum.already} were already there.` : ""}${sum.failed.length ? ` ${sum.failed.length} could not be copied, so keep the card. The first was ${sum.failed[0]}` : " Check a few before you erase the card."}`;
  } catch (err) {
    text = `The card was not fully copied. ${err.message}`;
  }
  copying = false;
  hub.say("main", text);
  hub.changed();
  notify("Camera card", text, "home");
  if (voice.on && voice.state === "waiting") voice.say(text);
}

// ---------- eyes and ears ----------

const photos = new Map(); // camera pictures being waited for
let photoCount = 0;

/** One picture of one screen. Homebase's own windows are hidden from it, unless the question is about them. */
async function takeScreen({ screen: which, homebase } = {}) {
  const displays = screen.getAllDisplays();
  const at = which ? displays[which - 1] : screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  if (!at) throw new Error(`There ${displays.length === 1 ? "is 1 screen" : `are ${displays.length} screens`}.`);
  const own = homebase ? [] : [win, hud].filter((w) => w?.isVisible());
  for (const w of own) w.setContentProtection(true);
  try {
    if (own.length) await new Promise((r) => setTimeout(r, 200));
    const big = Math.max(at.size.width, at.size.height) * at.scaleFactor;
    const shrink = Math.min(1, 1920 / big) * at.scaleFactor;
    const thumbnailSize = { width: Math.round(at.size.width * shrink), height: Math.round(at.size.height * shrink) };
    const sources = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize });
    const source = sources.find((s) => s.display_id === String(at.id)) ?? sources[displays.indexOf(at)] ?? sources[0];
    if (!source || source.thumbnail.isEmpty()) throw new Error("Windows did not hand over a picture of the screen.");
    return {
      image: source.thumbnail.toJPEG(85).toString("base64"),
      note: `The person's screen ${displays.indexOf(at) + 1} of ${displays.length}.${homebase ? "" : " Homebase's own windows are left out."}`,
    };
  } finally {
    for (const w of own) if (!w.isDestroyed()) w.setContentProtection(false);
  }
}

async function takePhoto() {
  const id = ++photoCount;
  const url = await new Promise((resolve) => {
    photos.set(id, resolve);
    setTimeout(() => resolve(null), 15e3);
    hud.webContents.send("photo", id);
  });
  photos.delete(id);
  if (!url?.startsWith("data:image/jpeg;base64,")) throw new Error("The camera could not be used. Plug one in, close other apps that use it, or allow it in Windows under Settings, Privacy & security, Camera.");
  return { image: url.slice(url.indexOf(",") + 1), note: "A picture from the person's webcam." };
}

/** Opens or closes the computer's sound to match the setting. Needs the same parts as voice, but not the microphone. */
async function tuneIn() {
  if (!senses.allowed("sound")) {
    senses.hearing = false;
    engine?.postMessage({ type: "close", source: "pc" });
    return pcSound(false);
  }
  try {
    await pack.ensure(TALK);
    if (!senses.allowed("sound")) return;
    startEngine().postMessage({ type: "open", dir: pack.dir, source: "pc" });
    await pcSound(true);
  } catch (err) {
    senses.set({ sound: false });
    senses.problem = err.message;
    pushState();
  }
}
/** Chromium only opens the computer's sound in answer to a click, which the switch in Settings was, in another window. */
const pcSound = (on) => hud?.webContents.executeJavaScript(`Sight.listen(${on})`, true);

/** What a spoken command may do to the windows. */
function appCommand(what) {
  if (what === "mute") changeVoice({ on: false });
  if (what === "eyes") senses.set({ screen: false, camera: false });
  if (what === "ears") {
    senses.set({ sound: false });
    tuneIn();
  }
  if (what === "hide") {
    win.hide();
    setHudMode("orb");
  }
  if (what === "orb" || what === "ring") setHudMode(what);
  if (what === "fill") {
    showWindow();
    fillScreen();
  }
}

ipcMain.on("mic", (e, samples) => {
  if (e.sender === hud?.webContents && voice?.on && samples instanceof Float32Array) engine?.postMessage({ type: "hear", source: "mic", samples });
});
ipcMain.on("pc-sound", (e, samples) => {
  // Its own voice comes out of the same speakers, so nothing is taken in while it talks.
  if (e.sender === hud?.webContents && senses?.hearing && voice.state !== "speaking" && samples instanceof Float32Array) engine?.postMessage({ type: "hear", source: "pc", samples });
});
ipcMain.on("level", (e, n) => {
  if (e.sender === hud?.webContents && win?.isVisible()) win.webContents.send("level", Number(n) || 0);
});

function setStartup(on) {
  // Only the installed app can register itself; a development copy would register plain Electron.
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: on });
}

// ---------- the ring and the small orb ----------

const hudSettings = () => ({ ...HUD_DEFAULTS, ...hub.settings.hud });

function hudArea() {
  const { pos } = hudSettings();
  return (pos ? screen.getDisplayNearestPoint(pos) : screen.getPrimaryDisplay()).workArea;
}

function layHud() {
  if (!hud || hud.isDestroyed()) return;
  const h = hudSettings();
  hud.setBounds(place(h[hudMode], h.pos, hudArea()));
  hud.setAlwaysOnTop(h.onTop, "floating");
}

function changeHud(patch) {
  const h = hudSettings();
  if (patch.ring) h.ring = clampSize("ring", patch.ring);
  if (patch.orb) h.orb = clampSize("orb", patch.orb);
  if (THEMES.includes(patch.theme)) h.theme = patch.theme;
  if (["tokyo", "clear"].includes(patch.scene)) {
    h.scene = patch.scene;
    h.glass = patch.scene === "tokyo" ? 10 : 26;
  }
  if (patch.glass !== undefined) h.glass = clampSize("glass", patch.glass);
  for (const k of ["onTop", "autoShrink", "claudeGlass", "hologram"]) if (typeof patch[k] === "boolean") h[k] = patch[k];
  if (patch.pos !== undefined) h.pos = patch.pos;
  const redress = glassy(h) !== glassy(hudSettings());
  hub.settings.hud = h;
  if (redress) for (const p of Object.values(pages)) p.webContents.reload();
  layHud();
  hub.changed();
}

function setHudMode(m) {
  hudMode = m;
  layHud();
  hud.showInactive();
  if (m === "ring") hud.focus();
  pushState();
}

/** Follows the mouse until the button is let go. Position comes from the system, so it works across screens. */
function dragHud(on) {
  clearInterval(dragTimer);
  dragTimer = null;
  const b = hud.getBounds();
  if (!on) return changeHud({ pos: { x: b.x + b.width / 2, y: b.y + b.height / 2 } });
  const from = screen.getCursorScreenPoint();
  const size = hudSettings()[hudMode];
  dragTimer = setInterval(() => {
    const now = screen.getCursorScreenPoint();
    // Size is set each time because Windows can drift it on scaled displays.
    hud.setBounds({ x: b.x + now.x - from.x, y: b.y + now.y - from.y, width: size, height: size });
  }, 16);
}

/** See-through windows can't use Windows' own resizing or maximizing, so the panel does both itself. */
function stretchPanel(edge) {
  clearInterval(stretchTimer);
  if (!edge) return;
  beforeFill = null;
  const b = win.getBounds();
  const from = screen.getCursorScreenPoint();
  stretchTimer = setInterval(() => {
    const now = screen.getCursorScreenPoint();
    win.setBounds(stretch(b, edge, now.x - from.x, now.y - from.y));
  }, 16);
}

function fillScreen() {
  const b = win.getBounds();
  const area = screen.getDisplayMatching(b).workArea;
  const full = b.width >= area.width && b.height >= area.height;
  win.setBounds(full && beforeFill ? beforeFill : area);
  beforeFill = full ? null : b;
}

function hudMenu() {
  const h = hudSettings();
  return Menu.buildFromTemplate([
    { label: "Talk to the main agent", click: () => showWindow("home") },
    { label: voice.on ? "Turn off voice" : "Turn on voice", click: () => (voice.on ? changeVoice({ on: false }) : showWindow("settings", { at: "voice" })) },
    { label: hudMode === "orb" ? "Open the ring" : "Shrink to the small orb", click: () => setHudMode(hudMode === "orb" ? "ring" : "orb") },
    { type: "separator" },
    { label: "Color", submenu: THEMES.map((t) => ({ label: t[0].toUpperCase() + t.slice(1), type: "radio", checked: h.theme === t, click: () => changeHud({ theme: t }) })) },
    { label: "Always on top", type: "checkbox", checked: h.onTop, click: (i) => changeHud({ onTop: i.checked }) },
    { label: "Reset position", click: () => changeHud({ pos: null }) },
    { type: "separator" },
    { label: "Undo the last change to the app", enabled: design.view().canUndo, click: () => design.undo() },
    { label: "Quit Homebase", click: () => app.quit() },
  ]);
}

function createHud() {
  hud = new BrowserWindow({
    ...place(hudSettings().ring, hudSettings().pos, hudArea()),
    title: "Homebase ring",
    frame: false,
    transparent: true,
    hasShadow: false,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    show: false,
    // This window also holds the microphone and speakers, so it has to keep going in the background.
    webPreferences: { preload: path.join(here, "preload.cjs"), contextIsolation: true, sandbox: true, autoplayPolicy: "no-user-gesture-required", backgroundThrottling: false },
  });
  lockDown(hud);
  hud.on("close", (e) => !quitting && e.preventDefault());
  hud.once("ready-to-show", () => {
    layHud();
    hud.showInactive();
  });
  hud.loadFile(path.join(here, "ui/hud.html"));
  screen.on("display-metrics-changed", layHud);
  screen.on("display-removed", layHud);
}

/** Tucks the ring away once the person moves on to another app. */
app.on("browser-window-blur", () => {
  setTimeout(() => {
    if (quitting || dragTimer || hudMode === "orb" || !hudSettings().autoShrink) return;
    if (!BrowserWindow.getFocusedWindow()) setHudMode("orb");
  }, 400);
});

/** GPU and network readings run only while someone can see them. */
function watchPc() {
  stats.watch(openTab === "pc" && !!win?.isVisible() && !win.isMinimized());
}

// ---------- windows ----------

function lockDown(w) {
  w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  w.webContents.on("will-navigate", (e) => e.preventDefault());
}

function openWebVideo(link) {
  const w = new BrowserWindow({
    width: 1100,
    height: 720,
    title: link.title,
    autoHideMenuBar: true,
    webPreferences: { sandbox: true, contextIsolation: true, partition: "persist:web-videos" },
  });
  w.webContents.session.setPermissionRequestHandler((_wc, permission, done) => done(permission === "fullscreen"));
  w.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) shell.openExternal(url);
    return { action: "deny" };
  });
  w.loadURL(link.url).catch(() => {});
}

const CLAUDE = process.env.HOMEBASE_CLAUDE_URL ?? "https://claude.ai/";
const hostIs = (url, ...names) => {
  try {
    const u = new URL(url);
    return u.origin === new URL(CLAUDE).origin || (u.protocol === "https:" && names.some((n) => u.hostname === n || u.hostname.endsWith(`.${n}`)));
  } catch {
    return false;
  }
};

const glassy = (h) => h.claudeGlass && h.scene === "tokyo";

/** A copy of Homebase built for one person can carry the link to their project in local.json, which is never published. */
const builtFor = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(here, "local.json"), "utf8"));
  } catch {
    return {};
  }
})();
const projectUrl = () => (hub.settings.projectUrl === undefined ? builtFor.projectUrl : hub.settings.projectUrl) ?? null;
const homeOf = (which) => (which === "project" ? projectUrl() : CLAUDE);

/** claude.ai runs in its own locked-down page with its own sign-in. It has no preload, so it can't use Homebase or read its data. */
function openClaude(which) {
  const claude = new WebContentsView({ webPreferences: { sandbox: true, contextIsolation: true, partition: "persist:claude" } });
  const page = claude.webContents;
  const allowed = ["clipboard-sanitized-write", "fullscreen"];
  page.session.setPermissionRequestHandler((_wc, permission, done) => done(allowed.includes(permission)));
  page.on("will-navigate", (e) => {
    if (hostIs(e.url, "claude.ai", "anthropic.com", "claude.com", "accounts.google.com", "appleid.apple.com")) return;
    e.preventDefault();
    if (e.url.startsWith("https://")) shell.openExternal(e.url);
  });
  page.setWindowOpenHandler(({ url }) => {
    // Sign-in windows have to stay here to finish; every other link goes to the normal browser.
    if (hostIs(url, "accounts.google.com", "appleid.apple.com"))
      return { action: "allow", overrideBrowserWindowOptions: { width: 520, height: 680, autoHideMenuBar: true, webPreferences: { sandbox: true, contextIsolation: true, partition: "persist:claude" } } };
    if (url.startsWith("https://")) shell.openExternal(url);
    return { action: "deny" };
  });
  // Only claude.ai turns to glass. Sign-in pages keep a normal white background.
  const dressed = () => glassy(hudSettings()) && hostIs(page.getURL(), "claude.ai");
  page.on("did-navigate", () => claude.setBackgroundColor(dressed() ? "#00000000" : "#ffffff"));
  page.on("dom-ready", () => {
    if (!dressed()) return;
    page.insertCSS(GLASS_CSS).catch(() => {});
    page.executeJavaScriptInIsolatedWorld(1001, [{ code: `(${glass})()` }]).catch(() => {});
  });
  page.on("did-fail-load", (_e, code, _text, _url, mainFrame) => {
    if (mainFrame && code !== -3) win.webContents.send("claude-problem", "Claude couldn't be reached. Check your internet connection, then choose Reload.");
  });
  claude.setBorderRadius(14);
  claude.setVisible(false);
  win.contentView.addChildView(claude);
  page.loadURL(homeOf(which)).catch(() => {});
  return claude;
}

function placeClaude(box, which) {
  for (const [k, p] of Object.entries(pages)) if (!box || k !== which) p.setVisible(false);
  if (!box || !homeOf(which)) return;
  const claude = (pages[which] ??= openClaude(which));
  const [x, y, width, height] = ["x", "y", "width", "height"].map((k) => Math.max(0, Math.round(Number(box[k]) || 0)));
  claude.setBounds({ x, y, width, height });
  claude.setVisible(true);
}

function createWindow() {
  win = new BrowserWindow({
    ...placePanel(place(hudSettings().ring, hudSettings().pos, hudArea()), hudArea()),
    minWidth: 680,
    minHeight: 480,
    frame: false,
    transparent: true,
    hasShadow: false,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    show: false,
    title: "Homebase",
    icon: path.join(here, "build/icon.png"),
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(here, "preload.cjs"), contextIsolation: true, sandbox: true },
  });
  lockDown(win);
  pinnable();
  for (const e of ["show", "hide", "minimize", "restore"])
    win.on(/** @type {any} */ (e), () => {
      watchPc();
      pushState();
    });
  win.on("close", (e) => {
    if (quitting) return;
    e.preventDefault(); // helpers keep working in the tray
    win.hide();
    if (!hub.settings.trayNoticeShown) {
      hub.settings.trayNoticeShown = true;
      hub.changed();
      notify("Homebase is still running", "Your helpers keep working. Right-click the orb to quit.");
    }
  });
  win.once("ready-to-show", () => win.show());
  win.loadFile(path.join(here, "ui/index.html"));
}

/** Tells Windows how to open Homebase again from the taskbar, so it can be pinned there whichever way it was started. */
function pinnable() {
  if (process.platform !== "win32" || !app.isPackaged) return;
  const icon = path.join(path.dirname(process.execPath), "icon.ico");
  const it = { program: process.execPath, iconPath: fs.existsSync(icon) ? icon : process.execPath, iconIndex: 0 };
  win.setAppDetails({ appId: APP_ID, appIconPath: it.iconPath, appIconIndex: 0, relaunchCommand: `"${process.execPath}"`, relaunchDisplayName: "Homebase" });
  app.setUserTasks([["Talk to Homebase", "--talk"], ["Tasks", "--tab=tasks"], ["Calendar", "--tab=calendar"], ["Open the ring", "--ring"]]
    .map(([title, args]) => ({ ...it, title, arguments: args, description: title })));
}
function fromTaskbar(argv) {
  const tab = argv.find((a) => a.startsWith("--tab="))?.slice(6);
  if (argv.includes("--ring")) return setHudMode("ring");
  if (argv.includes("--talk")) return actions.voiceTalk();
  showWindow(design.tabs().some((t) => t.id === tab) ? tab : undefined);
}

function showWindow(tab, detail) {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  if (tab) win.webContents.send("open-tab", tab, detail);
}

function start() {
  const data = path.join(app.getPath("userData"), "data");
  store = new Store(data);
  videos = new VideoLibrary();
  accounts = new Accounts({ store, secrets: { get: secret, set: setSecret }, onChange: pushState });
  design = new Design({ settings: () => hub.settings, changed: () => hub.changed(), look: hudSettings, setLook: changeHud });
  food = new Food({ store, onChange: pushState, ask: (q) => hub.ask(q) });
  center = new Center({
    store,
    file: process.env.HOMEBASE_REPORT ?? path.join(app.getPath("desktop"), "Homebase reports", "report.json"),
    addTask: (text, due) => hub.addTask(text, due),
    removeTask: (id) => hub.removeTask(id),
    onChange: pushState,
  });
  skills = new Skills({ settings: () => hub.settings, changed: () => hub.changed() });
  code = new ClaudeCode({ folder: path.join(app.getPath("userData"), "claude-code") });
  jarvis = new OpenJarvis({ folder: path.join(app.getPath("userData"), "open-jarvis"), pick: () => hub.settings.jarvisModel });
  senses = new Senses({ settings: () => hub.settings, changed: () => hub.changed(), onChange: pushState, screen: takeScreen, camera: takePhoto });
  hub = new Hub({
    store,
    design,
    senses,
    skills,
    food,
    center,
    styles: () => ["theme.css", "style.css"].map((f) => fs.readFileSync(path.join(here, "ui", f), "utf8")).join("\n"),
    accounts,
    getClient,
    outputs: path.join(app.getPath("documents"), "Homebase"),
    listVideos: () => videos.list(),
    onChange: () => {
      // A spoken question can end without an answer, for example when it is stopped.
      if (voice?.waiting && !hub.mainAbort && !hub.inbox.length) voice.finish();
      pushState();
    },
    onReply: (text, spoken) => voice.on && (spoken || voiceSettings().aloud) && voice.say(text, { ask: text.trim().endsWith("?") }),
    openTab: (tab) => showWindow(tab),
    onDelta: (d) => broadcast("delta", d),
    notify: (title, body, tab) => notify(title, body, tab),
  });
  spanish = new SpanishBot({
    store,
    onChange: pushState,
    onNew: (words) => notify("New Spanish words", words.map((w) => w.es).join(" · "), "spanish"),
    generate: async (known) => (canThink() ? generateWords(getClient(), hub.settings.helperModel, known) : []),
  });
  pack = new VoicePack({ dir: path.join(app.getPath("userData"), "voices"), onChange: pushState, unpack: unpackVoice });
  commands = new Commands({ hub, design, spanish, accounts, videos: () => videos.list(), pc: () => pcNow, show: showWindow, app: appCommand, food, center, skills: () => skills.list(), card: cardFound, copyCard: copyCards });
  voice = new Voice({
    worker: (m) => startEngine().postMessage(m),
    play: (a) => hud.webContents.send("audio", a),
    hush: () => hud && !hud.isDestroyed() && hud.webContents.send("hush"),
    run: (text) => commands.run(text),
    knows: (text) => !!commands.find(text),
    cancel: () => hub.stopMain(),
    voiceFor,
    onChange: pushState,
  });
  session.defaultSession.setPermissionRequestHandler((wc, permission, done) => done(permission === "fullscreen" || (["media", "display-capture"].includes(permission) && wc === hud?.webContents)));
  // Only the ring's window may open the computer's sound, and only while it is switched on.
  session.defaultSession.setDisplayMediaRequestHandler(async (req, done) => {
    if (req.frame !== hud?.webContents.mainFrame || !senses.allowed("sound")) return done({});
    const [video] = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 0, height: 0 } });
    done(video ? { video, audio: "loopback" } : {});
  });
  if (!hub.settings.startupSet && app.isPackaged) {
    setStartup(true);
    hub.settings.startupSet = true;
    hub.changed();
  }

  nativeTheme.themeSource = "dark"; // so claude.ai picks its dark colors when it follows the computer
  protocol.handle("media", (req) => videos.respond(req));
  Menu.setApplicationMenu(null);
  if (thinksWithCode()) checkCode();
  if (thinksHere()) checkJarvis();
  stats = new PcStats({ onSample: (s) => broadcast("stats", (pcNow = s)) });
  stats.start();
  createWindow();
  createHud();
  if (senses.allowed("sound")) hud.webContents.once("did-finish-load", tuneIn);
  if (voiceSettings().on)
    turnVoiceOn().then(() => {
      if (!voice.on || !voiceSettings().greet) return;
      const hour = new Date().getHours();
      voice.say(`${hour < 5 ? "Hello" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"}. ${commands.tasksAloud()}`);
    });
  videos.scan(videoFolders());

  tray = new Tray(nativeImage.createFromPath(path.join(here, "build/icon.png")).resize({ width: 16, height: 16 }));
  tray.setToolTip("Homebase");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Open Homebase", click: () => showWindow() },
      { label: "Open the ring", click: () => setHudMode("ring") },
      { label: "Reset ring position", click: () => changeHud({ pos: null }) },
      { type: "separator" },
      { label: "Quit", click: () => app.quit() },
    ]),
  );
  tray.on("click", () => showWindow());

  everyMinute();
  setInterval(everyMinute, 60e3);
}

app.on("before-quit", () => {
  if (quitting) return;
  quitting = true;
  clearInterval(dragTimer);
  clearInterval(stretchTimer);
  stats?.stop();
  globalShortcut.unregisterAll();
  engine?.kill();
  jarvis?.close();
  spanish?.changed();
  if (accounts) store.save("accounts", accounts.data);
  hub?.shutdown();
});
app.on("window-all-closed", () => {});
