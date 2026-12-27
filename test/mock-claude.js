import http from "node:http";

/** A stand-in for Claude's API. `script(body)` returns the content blocks for each request. */
export async function mockClaude(script) {
  const seen = [];
  const server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const c of req) raw += c;
    if (req.method === "GET") {
      res.setHeader("content-type", "application/json");
      return res.end(JSON.stringify({ data: [], has_more: false, first_id: null, last_id: null }));
    }
    const body = JSON.parse(raw);
    seen.push({ body, headers: req.headers });
    const out = await script(body, seen.length);
    if (out.status) {
      res.writeHead(out.status, { "content-type": "application/json" });
      return res.end(JSON.stringify({ type: "error", error: { type: out.type, message: out.type } }));
    }
    const blocks = out.blocks ?? out;
    const stop = out.stop ?? (blocks.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn");
    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (d) => res.write(`event: ${d.type}\ndata: ${JSON.stringify(d)}\n\n`);
    send({ type: "message_start", message: { id: `msg_${seen.length}`, type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 1 } } });
    blocks.forEach((b, index) => {
      if (b.type === "text") {
        send({ type: "content_block_start", index, content_block: { type: "text", text: "" } });
        send({ type: "content_block_delta", index, delta: { type: "text_delta", text: b.text } });
      } else {
        send({ type: "content_block_start", index, content_block: { ...b, input: {} } });
        send({ type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: JSON.stringify(b.input) } });
      }
      send({ type: "content_block_stop", index });
    });
    send({ type: "message_delta", delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 500 } });
    send({ type: "message_stop" });
    res.end();
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${server.address().port}`, seen, close: () => (server.closeAllConnections(), server.close()) };
}

let n = 0;
export const use = (name, input) => ({ type: "tool_use", id: `toolu_${++n}`, name, input });
export const text = (t) => ({ type: "text", text: t });
export const isMain = (body) => body.system.startsWith("You are the main agent");
