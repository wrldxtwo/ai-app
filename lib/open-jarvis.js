import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { AgentError } from "./loop.js";

/** What fits in the room below, in characters, next to Homebase's own instructions, its tools and the answer. */
const ROOM = 48000;
const TOKENS = 32768; // OpenJarvis gives 16,384 unless asked
const LONGEST_RESULT = 12000;
const ANSWER_TOKENS = 3000;

/** OpenJarvis's own settings for the copy Homebase runs: nothing is reported or kept, and nothing leaks
 * between conversations. Its filter for email addresses and phone numbers is off, because it also blanks them out of the
 * person's own tasks and here everything goes to a model on this computer. The one for passwords and keys stays on. */
const SETTINGS = `[engine]
default = "ollama"

[agent]
context_from_memory = false

[server]
agent = "orchestrator"

[tools]
enabled = "web_search"

[memory]
enabled = false

[security]
pii_scanner = false

[analytics]
enabled = false

[telemetry]
enabled = false

[traces]
enabled = false
`;

/**
 * Lets the agents think with a model on this computer, through the person's own copy of OpenJarvis
 * (github.com/open-jarvis/OpenJarvis). Homebase starts its server when it is first needed, on a local address with a
 * one-time password, and stops it on the way out. The model never sees pictures: OpenJarvis takes only words here.
 */
export class OpenJarvis {
  /** @param {{folder: string, pick?: () => string | undefined, find?: () => string | null, findOllama?: () => string | null, env?: Record<string, string>, patience?: number}} deps
   *  `folder` holds its settings, `pick` gives the chosen model */
  constructor({ folder, pick = () => undefined, find = findJarvis, findOllama = findOllamaExe, env = {}, patience = 120000 }) {
    this.folder = folder;
    this.pick = pick;
    this.find = find;
    this.findOllama = findOllama;
    this.extraEnv = env;
    this.patience = patience;
    this.models = [];
    this.server = null; // becomes { port, password } once it answers
    this.process = null;
    this.ollama = null; // set only when Homebase had to start it
  }

  env(password) {
    // Without these it can only use models on this computer, never an online service. It would still ask NVIDIA's website
    // for a list of models each time it starts, so that address is pointed at nothing.
    const own = Object.entries(process.env).filter(([k]) => !/(_API_KEY|_API_URL)$|^(OPENJARVIS|JARVIS|NIM)_/i.test(k));
    return { ...Object.fromEntries(own), OPENJARVIS_HOME: this.folder, OPENJARVIS_NO_UPDATE_CHECK: "1", NIM_HOST: "http://127.0.0.1:9", JARVIS_NUM_CTX: String(TOKENS), PYTHONUTF8: "1", ...this.extraEnv, OPENJARVIS_API_KEY: password };
  }

  /** Starts the server if it isn't running. Several callers share one start. */
  async ready() {
    this.server ??= this.launch();
    const starting = this.server;
    try {
      return await starting;
    } catch (err) {
      if (this.server === starting) this.server = null;
      throw err;
    }
  }

  async launch() {
    const file = this.find();
    if (!file) throw new AgentError("OpenJarvis is not installed on this computer. You can switch to Claude in Settings.");
    fs.mkdirSync(this.folder, { recursive: true });
    fs.writeFileSync(path.join(this.folder, "config.toml"), SETTINGS);
    await this.wakeOllama();
    const port = await freePort();
    const password = crypto.randomBytes(24).toString("hex");
    const p = spawn(file, ["serve", "--host", "127.0.0.1", "--port", String(port)], { cwd: this.folder, env: this.env(password), windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
    this.process = p;
    let said = "";
    let over = false;
    const gone = () => {
      over = true;
      if (this.process === p) this.process = this.server = null;
    };
    p.stderr.setEncoding("utf8").on("data", (d) => (said = (said + d).slice(-2000)));
    p.on("error", gone).on("close", gone);
    const at = { port, password };
    for (const until = Date.now() + this.patience; Date.now() < until && !over; await new Promise((r) => setTimeout(r, 300))) {
      const list = await call(at, "GET", "/v1/models", null, { wait: 5000 }).catch(() => null);
      if (list) return (this.keep(list), at);
    }
    if (!over) end(p);
    if (/no model available/i.test(said)) throw new AgentError("OpenJarvis has no model yet. Open PowerShell, type ollama pull qwen3.5:4b, and try again when it finishes.");
    if (/no inference engine/i.test(said)) throw new AgentError("OpenJarvis could not reach Ollama, which runs its models. Open Ollama from the Start menu and try again.");
    throw new AgentError(over ? "OpenJarvis stopped while starting. Try again, or switch to Claude in Settings." : "OpenJarvis took too long to start. Try again in a minute.");
  }

  /** Ollama normally starts with Windows. This covers the times it was closed. */
  async wakeOllama() {
    const up = () => call({ port: 11434 }, "GET", "/api/version", null, { wait: 1500 }).then(() => true, () => false);
    const file = this.findOllama();
    if (!file || (await up())) return;
    // Flash attention crashes Ollama on long questions with some AMD cards. Without it, more of the model sits in normal memory.
    const env = { OLLAMA_FLASH_ATTENTION: "0", ...process.env };
    this.ollama = spawn(file, ["serve"], { env, windowsHide: true, stdio: "ignore" }).on("error", () => {});
    for (let i = 0; i < 40 && !(await up()); i++) await new Promise((r) => setTimeout(r, 250));
  }

  /** Models that Ollama only passes on to its website are left out, so nothing said here leaves the computer that way. */
  keep(list) {
    this.models = (list.data ?? []).filter((m) => !["nim", "litellm"].includes(m.owned_by)).map((m) => m.id).filter((id) => typeof id === "string" && !/[:-]cloud$/.test(id));
  }

  /** @returns {Promise<{installed: boolean, ready: boolean, models: string[], model: string | null, problem: string | null}>} */
  async status() {
    if (!this.find()) return { installed: false, ready: false, models: [], model: null, problem: null };
    try {
      this.keep(await call(await this.ready(), "GET", "/v1/models", null, { wait: 15000 }));
      return { installed: true, ready: this.models.length > 0, models: this.models, model: this.model(), problem: this.models.length ? null : "OpenJarvis has no model yet." };
    } catch (err) {
      return { installed: true, ready: false, models: [], model: null, problem: err.message };
    }
  }

  model() {
    const chosen = this.pick();
    return chosen && this.models.includes(chosen) ? chosen : (this.models[0] ?? null);
  }

  /** Stops only what Homebase started, and gives back the memory the model was using. */
  close() {
    for (const p of [this.process, this.ollama]) if (p) end(p);
    this.process = this.server = this.ollama = null;
  }

  /** One turn of the model with tools it may ask for. OpenJarvis hands those requests back instead of acting on them. */
  async turn({ system, messages, tools, signal, onText = (_t) => {} }) {
    signal?.throwIfAborted();
    const at = await this.ready();
    signal?.throwIfAborted();
    const model = this.model();
    if (!model) throw new AgentError("OpenJarvis has no model yet. Open PowerShell, type ollama pull qwen3.5:4b, and try again when it finishes.");
    let text = "";
    let finish = null;
    const calls = [];
    await call(at, "POST", "/v1/chat/completions", { model, stream: true, temperature: 0.3, max_tokens: ANSWER_TOKENS, messages: [{ role: "system", content: system }, ...messages], tools }, {
      signal,
      onEvent: (e) => {
        const c = e.choices?.[0];
        if (!c) return;
        const bit = c.delta?.content;
        // Failures arrive as part of the answer, in a last piece of their own.
        if (bit && c.finish_reason && /^\s*Error during generation:/.test(bit)) throw broke(bit.replace(/^\s*Error during generation:\s*/, ""));
        if (bit) onText(((text += bit), bit));
        for (const t of c.delta?.tool_calls ?? []) if (t.function?.name) calls.push({ name: t.function.name, input: t.function.arguments });
        finish = c.finish_reason ?? finish;
      },
    });
    if (!finish) throw broke("The answer was cut off.");
    return { text: text.replace(/<think>[\s\S]*?<\/think>/g, "").trim(), calls, finish };
  }

  /** The same job as runLoop, and it keeps the conversation in the same form, so a person can switch between them. */
  async loop({ system, messages, tools, serverTools = [], signal, maxSteps = 25, takeNotes = () => [], onText = (_t) => {}, onMessage = (_m) => {}, save = () => {} }) {
    const all = serverTools.length ? [...tools, this.webTool(signal, onMessage)] : tools;
    const byName = new Map(all.map((t) => [t.name, t]));
    const offered = all.map(asFunction);
    for (let step = 0; step < maxSteps; step++) {
      const { text, calls, finish } = await this.turn({ system, messages: recent(messages), tools: offered, signal, onText });
      if (finish === "length" && calls.length) throw new AgentError("The answer was too long and got cut off. Try a smaller job.");
      const uses = calls.map((c) => ({ type: "tool_use", id: `toolu_${crypto.randomBytes(12).toString("hex")}`, name: c.name, input: readJson(c.input) ?? {} }));
      const content = [...(text ? [{ type: "text", text }] : []), ...uses];
      if (content.length) onMessage({ content });
      if (!calls.length) {
        if (content.length) messages.push({ role: "assistant", content });
        const notes = takeNotes();
        if (notes.length) messages.push({ role: "user", content: notes.join("\n\n") });
        save();
        if (notes.length) continue;
        if (!text) throw new AgentError("The model on this computer gave no answer. Try again, or say it another way.");
        return text;
      }
      const results = [];
      // One after another: a small computer has no room for several at once, and later calls often lean on earlier ones.
      for (const c of uses) {
        const [out, is_error] = await use(byName.get(c.name), c);
        results.push({ type: "tool_result", tool_use_id: c.id, content: out, is_error });
      }
      messages.push({ role: "assistant", content });
      messages.push({ role: "user", content: [...results, ...takeNotes().map((t) => ({ type: "text", text: t }))] });
      save();
      signal?.throwIfAborted();
    }
    throw new AgentError(`Stopped after ${maxSteps} steps, because the model on this computer was not getting further. You can continue it.`);
  }

  /** Web searches go through OpenJarvis's own agent, which has a search tool. Only the question leaves the computer. */
  webTool(signal, onMessage) {
    return {
      name: "search_web",
      description: "Search the web and get an answer with sources. Ask one clear question at a time, with no personal details in it.",
      schema: z.object({ question: z.string() }),
      run: async ({ question }) => {
        onMessage({ content: [{ type: "server_tool_use", name: "web_search", input: { query: question } }] });
        const ask = `Use web_search to answer this, then give the answer with the link of every page you used. If the search fails, say so and do not answer from memory.\n\n${question}`;
        const res = await call(await this.ready(), "POST", "/v1/chat/completions", { model: this.model(), stream: false, max_tokens: 2000, messages: [{ role: "user", content: ask }] }, { signal });
        return res.choices?.[0]?.message?.content || "The search gave no answer.";
      },
    };
  }

  /** One question with no memory. The answer is asked for through a tool, which small models follow better than a form. */
  async once({ system, content, schema = null, signal = undefined }) {
    if (content.some((b) => b.type === "image")) throw new AgentError("OpenJarvis can't look at pictures. Describe it in words, or switch to Claude in Settings.");
    const parameters = schema ?? { type: "object", properties: { text: { type: "string" } }, required: ["text"] };
    const tools = [{ type: "function", function: { name: "answer", description: "Give your answer.", parameters } }];
    const { text, calls } = await this.turn({ system: `${system}\n\nGive your answer by calling the answer tool once.`, messages: [{ role: "user", content: plain(content) }], tools, signal });
    const given = calls.find((c) => c.name === "answer");
    const value = readJson(given?.input) ?? readJson(text.replace(/^[^{]*|[^}]*$/g, ""));
    if (schema) return value;
    return String(value?.text ?? text).trim();
  }
}

/** Where OpenJarvis's Windows installer puts it, then where a hand-made copy usually is. */
export function findJarvis() {
  const win = process.platform === "win32";
  const roots = [process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "OpenJarvis"), path.join(os.homedir(), ".openjarvis"), path.join(os.homedir(), "OpenJarvis")].filter(Boolean);
  const files = roots.flatMap((r) => [path.join(r, "src"), r]).map((r) => path.join(r, ".venv", win ? "Scripts" : "bin", win ? "jarvis.exe" : "jarvis"));
  return files.find((f) => fs.existsSync(f)) ?? null;
}
function findOllamaExe() {
  const win = process.platform === "win32";
  const folders = [win && process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs", "Ollama"), path.join(os.homedir(), "ollama"), ...(process.env.PATH ?? "").split(path.delimiter)];
  return folders.filter(Boolean).map((f) => path.join(f, win ? "ollama.exe" : "ollama")).find((f) => fs.existsSync(f)) ?? null;
}

/** Both programs start others to do the work, which Windows would leave running. */
function end(p) {
  if (p.exitCode !== null || !p.pid) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(p.pid), "/t", "/f"], { windowsHide: true, timeout: 5000 });
  else p.kill();
}

function broke(text) {
  if (/not reachable|connect/i.test(text)) return new AgentError("OpenJarvis could not reach Ollama, which runs its models. Open Ollama from the Start menu and try again.");
  if (/memory/i.test(text)) return new AgentError("This computer ran out of memory for that model. Close some programs, or choose a smaller model in Settings.");
  return new AgentError(`OpenJarvis could not finish. ${text.trim().slice(0, 300)}`);
}

const plain = (content) => (typeof content === "string" ? content : content.filter((b) => b.type === "text").map((b) => b.text).join("\n"));
function readJson(v) {
  if (v && typeof v === "object") return v;
  try {
    const out = JSON.parse(v);
    return out && typeof out === "object" ? out : null;
  } catch {
    return null;
  }
}

async function use(tool, { name, input }) {
  if (!tool) return [`There is no tool named ${name}.`, true];
  const parsed = tool.schema.safeParse(input);
  if (!parsed.success) return [z.prettifyError(parsed.error), true];
  try {
    const out = await tool.run(parsed.data);
    return [typeof out === "string" ? out : (JSON.stringify(out) ?? "Done."), false];
  } catch (err) {
    return [err.message, true];
  }
}

function asFunction(t) {
  const { $schema: _drop, ...parameters } = z.toJSONSchema(t.schema);
  return { type: "function", function: { name: t.name, description: t.description, parameters } };
}

/** The newest part of the conversation that fits, in the form OpenJarvis takes. It always starts with something the person said. */
export function recent(messages, room = ROOM) {
  const turns = [];
  for (const m of messages) {
    const out = convert(m);
    if (!turns.length || (m.role === "user" && !out.some((x) => x.role === "tool"))) turns.push([]);
    turns.at(-1).push(...out);
  }
  const size = (t) => JSON.stringify(t).length;
  const kept = [];
  let left = room;
  for (const t of turns.reverse()) {
    if (kept.length && size(t) > left) break;
    left -= size(t);
    kept.unshift(t);
  }
  // One long turn, such as a helper with many steps, keeps its question and its newest steps.
  const [first, ...rest] = kept.flat();
  while (rest.length > 2 && size([first, ...rest]) > room) {
    rest.shift();
    while (rest[0]?.role === "tool") rest.shift();
  }
  return first ? [first, ...rest] : [];
}

function convert(m) {
  if (typeof m.content === "string") return [{ role: m.role, content: m.content }];
  const text = plain(m.content);
  if (m.role === "assistant") {
    const calls = m.content.filter((b) => b.type === "tool_use").map((b) => ({ id: b.id, type: "function", function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) } }));
    return text || calls.length ? [{ role: "assistant", content: text, ...(calls.length && { tool_calls: calls }) }] : [];
  }
  const results = m.content.filter((b) => b.type === "tool_result").map((b) => {
    const said = plain(b.content ?? "");
    return { role: "tool", tool_call_id: b.tool_use_id, content: said.length > LONGEST_RESULT ? `${said.slice(0, LONGEST_RESULT)}\n[The rest was left out because it is too long.]` : said };
  });
  return [...results, ...(text ? [{ role: "user", content: text }] : [])];
}

const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer().on("error", reject);
  s.listen(0, "127.0.0.1", () => {
    const { port } = /** @type {net.AddressInfo} */ (s.address());
    s.close(() => resolve(port));
  });
});

/**
 * One request to this computer. Plain http has no time limit of its own, and a slow computer can take minutes to begin.
 * @param {{port: number, password?: string}} at
 * @param {string} method
 * @param {string} where
 * @param {any} body
 * @param {{signal?: AbortSignal, wait?: number, onEvent?: (e: any) => void}} [options]
 * @returns {Promise<any>}
 */
function call({ port, password }, method, where, body, { signal, wait, onEvent } = {}) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : "";
    const headers = { ...(password && { authorization: `Bearer ${password}` }), ...(data && { "content-type": "application/json", "content-length": Buffer.byteLength(data) }) };
    const lost = () => reject(signal?.aborted ? signal.reason : new AgentError("OpenJarvis stopped answering. Try again, or switch to Claude in Settings."));
    const req = http.request({ host: "127.0.0.1", port, method, path: where, headers, signal }, (res) => {
      let raw = "";
      res.setEncoding("utf8").on("error", lost).on("aborted", lost);
      res.on("data", (d) => {
        raw += d;
        if (!onEvent || res.statusCode !== 200) return;
        const lines = raw.split("\n");
        raw = lines.pop();
        try {
          for (const l of lines) if (l.startsWith("data: ") && l.trim() !== "data: [DONE]") onEvent(JSON.parse(l.slice(6)));
        } catch (err) {
          reject(err instanceof AgentError ? err : broke("Its answer could not be read."));
          req.destroy();
        }
      });
      res.on("end", () => {
        if (res.statusCode !== 200) return reject(broke(readJson(raw)?.detail?.toString() ?? `Error ${res.statusCode}.`));
        if (onEvent) return resolve(null);
        const out = readJson(raw);
        if (out) resolve(out);
        else reject(broke("Its answer could not be read."));
      });
    });
    if (wait) req.setTimeout(wait, () => req.destroy());
    req.on("error", lost);
    req.end(data);
  });
}
