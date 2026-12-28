import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { AgentError } from "./loop.js";

/**
 * Lets the agents think through the person's own copy of Claude Code (`claude -p`) in place of an API key. Claude Code is
 * run as published and does its own signing in; Homebase never sees or keeps that sign-in. It gets no shell and no files:
 * only Homebase's own tools, offered on a local address with a one-time password, and the web for helpers that use it.
 */
export class ClaudeCode {
  /** @param {{folder: string, find?: () => string | null, env?: Record<string, string>}} deps `folder` is an empty place to run in */
  constructor({ folder, find = findClaude, env = {} }) {
    this.folder = folder;
    this.find = find;
    this.extraEnv = env;
  }

  env() {
    // Settings meant for other uses of Claude on this computer must not change who pays or where requests go.
    const own = Object.entries(process.env).filter(([k]) => !/^(ANTHROPIC_|CLAUDE)/i.test(k));
    return { ...Object.fromEntries(own), CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1", ...this.extraEnv };
  }

  start(args, input) {
    const file = this.find();
    if (!file) throw new AgentError("Claude Code is not installed on this computer. You can switch to an API key in Settings.");
    fs.mkdirSync(this.folder, { recursive: true });
    const p = spawn(file, args, { cwd: this.folder, env: this.env(), windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    p.stdin.on("error", () => {});
    p.stdin.end(input);
    return p;
  }

  /** @returns {Promise<{installed: boolean, signedIn: boolean}>} */
  async status() {
    if (!this.find()) return { installed: false, signedIn: false };
    try {
      const p = this.start(["auth", "status"], "");
      let out = "";
      p.stdout.on("data", (d) => (out += d));
      await new Promise((resolve, reject) => {
        const t = setTimeout(() => p.kill(), 20000);
        p.on("error", reject).on("close", () => (clearTimeout(t), resolve(null)));
      });
      return { installed: true, signedIn: !!JSON.parse(out).loggedIn };
    } catch {
      return { installed: true, signedIn: false };
    }
  }

  /** Runs `claude -p` once and hands over each message it prints. Resolves with its result message. */
  async run({ args, input, signal, onEvent = (_e) => {} }) {
    signal?.throwIfAborted();
    const p = this.start(["-p", "--output-format", "stream-json", "--verbose", "--setting-sources", "", "--disable-slash-commands", "--permission-mode", "dontAsk", ...args], input);
    const stop = () => p.kill();
    signal?.addEventListener("abort", stop, { once: true });
    let left = "";
    let errors = "";
    let result = null;
    const take = (line) => {
      if (!line.trim()) return;
      let e;
      try {
        e = JSON.parse(line);
      } catch {
        return;
      }
      if (e.type === "result") result = e;
      onEvent(e);
    };
    p.stdout.setEncoding("utf8").on("data", (d) => {
      const lines = (left + d).split("\n");
      left = lines.pop();
      lines.forEach(take);
    });
    p.stderr.setEncoding("utf8").on("data", (d) => (errors = (errors + d).slice(-2000)));
    try {
      await new Promise((resolve, reject) => p.on("error", reject).on("close", resolve));
    } finally {
      signal?.removeEventListener("abort", stop);
    }
    take(left);
    signal?.throwIfAborted();
    if (!result || result.is_error) throw problem([result?.result, ...(result?.errors ?? []), errors].filter(Boolean).join(" "));
    return result;
  }

  /**
   * The same job as runLoop. Claude Code keeps the conversation itself; `memo` remembers which one, and how many of
   * `messages` it has had. A conversation begun with an API key is carried over as a short written summary.
   */
  async loop({ model, system, messages, tools, serverTools = [], signal, memo, takeNotes = () => [], onText = (_t) => {}, onMessage = (_m) => {}, save = () => {} }) {
    const web = serverTools.length ? ["WebSearch", "WebFetch"] : [];
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "homebase-"));
    const server = await offerTools(tools);
    try {
      const mcp = path.join(temp, "tools.json");
      const about = path.join(temp, "system.txt");
      fs.writeFileSync(mcp, JSON.stringify({ mcpServers: { homebase: { type: "http", url: server.url, headers: { Authorization: `Bearer ${server.password}` } } } }), { mode: 0o600 });
      fs.writeFileSync(about, system);
      for (;;) {
        const resume = memo.session && memo.had <= messages.length && !messages.slice(memo.had).some((m) => m.role === "assistant") ? memo.session : null;
        // Without a conversation to go on with, or after an API key was used in between, it starts a new one.
        const fresh = messages.slice(resume ? memo.had : lastAsk(messages));
        const input = fresh.filter((m) => m.role === "user").map((m) => plain(m.content)).filter(Boolean).join("\n\n") || "Continue.";
        const opening = resume ? input : `${recap(messages.slice(0, messages.length - fresh.length))}${input}`;
        let result;
        try {
          result = await this.run({
            signal,
            input: opening,
            args: ["--include-partial-messages", "--model", model, "--system-prompt-file", about, "--mcp-config", mcp, "--strict-mcp-config",
              "--tools", web.join(","), "--allowedTools", ["mcp__homebase__*", ...web].join(","), ...(resume ? ["--resume", resume] : [])],
            onEvent: (e) => {
              if (e.type === "system" && e.subtype === "init") {
                Object.assign(memo, { session: e.session_id, had: messages.length });
                save();
              }
              if (e.parent_tool_use_id) return;
              if (e.type === "stream_event" && e.event?.delta?.type === "text_delta") onText(e.event.delta.text);
              if (e.type === "assistant" && !e.error) onMessage({ content: e.message.content.map(asServerTool) });
            },
          });
        } catch (err) {
          if (!resume || !/no conversation found/i.test(err.message)) throw err;
          memo.session = null; // its record was cleaned up, so a new conversation starts from the summary
          continue;
        }
        const text = String(result.result ?? "").trim();
        if (text) messages.push({ role: "assistant", content: [{ type: "text", text }] });
        memo.had = messages.length;
        const notes = takeNotes();
        if (notes.length) messages.push({ role: "user", content: notes.join("\n\n") });
        save();
        if (!notes.length) return text;
      }
    } finally {
      server.close();
      fs.rmSync(temp, { recursive: true, force: true });
    }
  }

  /** One question with no tools and no memory. `content` is the same as in the API, so it can hold a picture. */
  async once({ model, system, content, schema = null, signal = undefined }) {
    const result = await this.run({
      signal,
      input: `${JSON.stringify({ type: "user", message: { role: "user", content }, parent_tool_use_id: null, session_id: "" })}\n`,
      args: ["--input-format", "stream-json", "--no-session-persistence", "--model", model, "--system-prompt", system, "--strict-mcp-config", "--tools", "", ...(schema ? ["--json-schema", JSON.stringify(schema)] : [])],
    });
    return schema ? result.structured_output : String(result.result ?? "").trim();
  }
}

/** Where the official installer puts Claude Code, then anywhere else it can be started from. */
export function findClaude() {
  const names = process.platform === "win32" ? ["claude.exe"] : ["claude"];
  const folders = [path.join(os.homedir(), ".local", "bin"), ...(process.env.PATH ?? "").split(path.delimiter)];
  for (const f of folders) for (const n of names) if (f && fs.existsSync(path.join(f, n))) return path.join(f, n);
  return null;
}

function problem(text) {
  if (/not logged in|\/login|authentication|oauth|401/i.test(text)) return new AgentError("Claude Code is not signed in. Open Claude Code, sign in there, and try again.");
  if (/limit/i.test(text) && /reset|reached|hit/i.test(text)) return new AgentError(`Your Claude plan's limit is used up for now. ${text.slice(0, 200)}`);
  return new AgentError(`Claude Code could not finish. ${text.slice(0, 300) || "It stopped without saying why."}`);
}

const plain = (content) => (typeof content === "string" ? content : content.filter((b) => b.type === "text").map((b) => b.text).join("\n"));
/** Where the newest run of things said by the person begins. */
function lastAsk(messages) {
  let i = messages.length;
  while (i > 0 && messages[i - 1].role === "user" && plain(messages[i - 1].content)) i--;
  return i;
}
function recap(before) {
  const said = before.map((m) => [m.role, plain(m.content)]).filter(([, t]) => t).slice(-12);
  return said.length ? `Earlier in this conversation:\n${said.map(([r, t]) => `${r === "user" ? "Them" : "You"}: ${t.slice(0, 1500)}`).join("\n")}\n\nNow:\n` : "";
}
const asServerTool = (b) => (b.type === "tool_use" && ["WebSearch", "WebFetch"].includes(b.name) ? { ...b, type: "server_tool_use", name: b.name === "WebSearch" ? "web_search" : "web_fetch" } : b);

/** Offers tools over MCP on this computer only, for as long as one run lasts. */
export async function offerTools(tools) {
  const password = crypto.randomBytes(24).toString("hex");
  const byName = new Map(tools.map((t) => [t.name, t]));
  const answer = {
    initialize: (p) => ({ protocolVersion: p.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "homebase", version: "1" } }),
    ping: () => ({}),
    "tools/list": () => ({ tools: tools.map((t) => {
      const { $schema: _drop, ...inputSchema } = z.toJSONSchema(t.schema);
      return { name: t.name, description: t.description, inputSchema };
    }) }),
    "tools/call": async ({ name, arguments: input = {} }) => {
      const reply = (text, isError = false) => ({ content: [{ type: "text", text }], isError });
      const tool = byName.get(name);
      if (!tool) return reply(`There is no tool named ${name}.`, true);
      const parsed = tool.schema.safeParse(input);
      if (!parsed.success) return reply(z.prettifyError(parsed.error), true);
      try {
        const out = await tool.run(parsed.data);
        return reply(typeof out === "string" ? out : JSON.stringify(out) ?? "Done.");
      } catch (err) {
        return reply(err.message, true);
      }
    },
  };
  const server = http.createServer(async (req, res) => {
    const end = (code, body) => {
      res.writeHead(code, { "content-type": "application/json" });
      res.end(body && JSON.stringify(body));
    };
    if (req.headers.authorization !== `Bearer ${password}`) return end(403);
    if (req.method !== "POST") return end(405);
    try {
      let raw = "";
      for await (const c of req) raw += c;
      const { id, method, params = {} } = JSON.parse(raw);
      if (id === undefined) return end(202);
      if (!Object.hasOwn(answer, method)) return end(200, { jsonrpc: "2.0", id, error: { code: -32601, message: "Unknown method" } });
      end(200, { jsonrpc: "2.0", id, result: await answer[method](params) });
    } catch {
      end(400);
    }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", () => r(null)));
  const { port } = /** @type {import("node:net").AddressInfo} */ (server.address());
  return { url: `http://127.0.0.1:${port}/mcp`, password, close: () => (server.closeAllConnections(), server.close()) };
}
