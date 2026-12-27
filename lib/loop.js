import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

const BETAS = ["server-side-fallback-2026-07-01", "compact-2026-01-12"];

/** A failure whose message is written for the person using the app. */
export class AgentError extends Error {}

/** @typedef {{name: string, description: string, schema: z.ZodType, run: (input: any) => any}} LocalTool */

/** @param {LocalTool} t */
function toApiTool(t) {
  const { $schema: _drop, ...input_schema } = z.toJSONSchema(t.schema);
  return {
    name: t.name,
    description: t.description,
    eager_input_streaming: true,
    input_schema: /** @type {any} */ (input_schema),
  };
}

export const textOf = (content) =>
  content
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("")
    .trim();

export function explain(err) {
  if (err instanceof AgentError) return err.message;
  if (err instanceof Anthropic.AuthenticationError)
    return "Claude did not accept the API key. Check it in Settings.";
  if (err instanceof Anthropic.PermissionDeniedError)
    return "This API key is not allowed to use the chosen model. Check it in Settings.";
  if (err instanceof Anthropic.RateLimitError)
    return "Claude is limiting requests on this key right now. Try again in a minute.";
  if (err instanceof Anthropic.APIConnectionError)
    return "Could not reach Claude. Check your internet connection and try again.";
  if (err instanceof Anthropic.APIError) return `Claude returned an error: ${err.message}`;
  return `Something went wrong: ${err.message}`;
}

/**
 * Runs one agent until it finishes its turn. `messages` is only ever appended to, and each
 * assistant turn is added together with its tool results, so a saved conversation can always resume.
 */
export async function runLoop({
  client,
  model,
  system,
  messages,
  tools,
  serverTools = [],
  signal,
  maxSteps = 40,
  takeNotes = () => [],
  onText = (_t) => {},
  onMessage = (_m) => {},
  onUsage = (_u) => {},
  save = () => {},
}) {
  const byName = new Map(tools.map((t) => [t.name, t]));
  const apiTools = [...tools.map(toApiTool), ...serverTools];
  let badJson = 0;

  for (let step = 0; step < maxSteps; step++) {
    const stream = client.beta.messages.stream(
      {
        model,
        max_tokens: 64000,
        system,
        tools: apiTools,
        messages,
        cache_control: { type: "ephemeral" },
        output_config: { effort: "medium" },
        fallbacks: "default",
        context_management: { edits: [{ type: "compact_20260112" }] },
        betas: BETAS,
      },
      { signal },
    );
    stream.on("text", onText);

    let message;
    try {
      message = await stream.finalMessage();
      badJson = 0;
    } catch (err) {
      // Unreadable tool input is worth another try; API errors (and Stop) are not.
      if (err instanceof Anthropic.APIError || signal?.aborted || badJson++ >= 2) throw err;
      continue;
    }
    onUsage(message.usage);

    if (message.stop_reason === "refusal")
      throw new AgentError("Claude declined this request. Try wording it differently.");
    const calls = message.content.filter((b) => b.type === "tool_use");
    if (message.stop_reason === "max_tokens" && calls.length)
      throw new AgentError("The answer was too long and got cut off. Try a smaller job.");

    onMessage(message);

    if (message.stop_reason === "pause_turn") {
      messages.push({ role: "assistant", content: message.content });
      save();
      continue;
    }
    if (message.stop_reason !== "tool_use") {
      if (!["end_turn", "max_tokens", "stop_sequence"].includes(message.stop_reason))
        throw new AgentError(`Claude stopped early (${message.stop_reason}). Try again.`);
      // An empty turn can't be sent back, so it is not kept.
      if (message.content.length) messages.push({ role: "assistant", content: message.content });
      const notes = takeNotes();
      if (notes.length) messages.push({ role: "user", content: notes.join("\n\n") });
      save();
      if (notes.length) continue;
      return textOf(message.content);
    }

    const results = await Promise.all(
      calls.map(async (call) => {
        const reply = (content, is_error = false) => ({
          type: "tool_result",
          tool_use_id: call.id,
          content,
          is_error,
        });
        const tool = byName.get(call.name);
        if (!tool) return reply(`There is no tool named ${call.name}.`, true);
        const parsed = tool.schema.safeParse(call.input);
        if (!parsed.success)
          return reply(JSON.stringify({ INVALID_JSON: JSON.stringify(call.input) }), true);
        try {
          const out = await tool.run(parsed.data);
          return reply(typeof out === "string" ? out : JSON.stringify(out));
        } catch (err) {
          return reply(err.message, true);
        }
      }),
    );
    messages.push({ role: "assistant", content: message.content });
    messages.push({
      role: "user",
      content: [...results, ...takeNotes().map((text) => ({ type: "text", text }))],
    });
    save();
    signal?.throwIfAborted();
  }
  throw new AgentError(`Stopped after ${maxSteps} steps so it would not keep spending. You can continue it.`);
}
