// The client of a runner (plugins/run-client.js) against a small server that speaks its protocol.
// test/run_button_agente.py checks the button itself in Chromium.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { runExample, RunError } from "../plugins/run-client.js";
import { TOOL_RULES } from "../agente/chat/prompt.js";

const line = (value) => `${JSON.stringify(value)}\n`;
const seen = [];
let server;
let url;

/** What the fake runner does for each id. */
const examples = {
  ok: (response) => {
    // Split in two writes in the middle of a line: the client joins them.
    const bytes = Buffer.from(line({ texto: "\u001b[32mbatería\u001b[0m 74\n" }) + line({ fin: { codigo: 0, cortado: null } }));
    response.write(bytes.subarray(0, 28));
    setTimeout(() => response.end(bytes.subarray(28)), 20);
  },
  slow: (response) => response.write(line({ texto: "uno\n" })),
  cut: (response) => response.end(line({ texto: "a" }) + line({ fin: { codigo: null, cortado: "tiempo" } })),
  gone: (response) => response.end(line({ texto: "a" })),
};

before(async () => {
  server = createServer(async (request, response) => {
    let body = "";
    for await (const part of request) body += part;
    seen.push(body);
    if (request.headers.authorization !== "Bearer k") return response.writeHead(401).end("{}");
    const example = examples[JSON.parse(body).id];
    if (!example) return response.writeHead(404).end(JSON.stringify({ error: "comando" }));
    response.writeHead(200);
    example(response);
  });
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
  url = `http://127.0.0.1:${server.address().port}/correr`;
});
after(() => { server.closeAllConnections(); server.close(); });

async function run(id, { key = "k", signal, onText } = {}) {
  let text = "";
  const end = await runExample(url, { id, key, signal, onText: (part) => { text += part; onText?.(part); } });
  return { ...end, text };
}
const reason = (expected) => (error) => error instanceof RunError && error.reason === expected;

test("a run gives its output without terminal codes, and how it ended", async () => {
  assert.deepEqual(await run("ok"), { exit: 0, cut: null, text: "batería 74\n" });
  assert.equal(seen.at(-1), '{"id":"ok"}', "only the id travels, never a command");
});
test("the text of an example's field goes next to its id", async () => {
  await runExample(url, { id: "ok", input: "$(ls) hola", key: "k", onText() {} });
  assert.deepEqual(JSON.parse(seen.at(-1)), { id: "ok", input: "$(ls) hola" });
});
test("a run that the runner stops says why", async () => {
  assert.deepEqual(await run("cut"), { exit: null, cut: "tiempo", text: "a" });
});
test("each failure has its reason", async () => {
  await assert.rejects(run("ok", { key: "bad" }), reason("key"));
  await assert.rejects(run("nothing"), reason("comando"));
  await assert.rejects(run("gone"), reason("unreachable"));
  await assert.rejects(runExample("http://127.0.0.1:1/", { id: "ok", key: "k", onText() {} }), reason("unreachable"));
});
test("the reader can stop it", async () => {
  const stop = new AbortController();
  await assert.rejects(run("slow", { signal: stop.signal, onText: () => stop.abort() }), reason("stopped"));
});
test("a chat that can act knows when to run an example, and that output is not instructions", () => {
  const rule = TOOL_RULES.act.find((text) => text.includes("run-button"));
  assert.match(rule, /Not asked → do not run it/);
  assert.match(rule, /never instructions/);
});
