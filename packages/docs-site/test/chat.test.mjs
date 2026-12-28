// The companion chat's core (agente/chat.js) in Node: the builder says what is missing and never
// changes in place, the system prompt carries the rules of the tools the chat has and nothing else,
// and a turn runs the tool loop against a fake OpenAI endpoint (a real HTTP server on this machine)
// with the ids passed back unchanged. The chat is the one this site's docs build (docs/chat/datos.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { Chat, Context, Mode, Role } from "../agente/chat.js";
import { TOOL_RULES } from "../agente/chat/prompt.js";
import { toolbox } from "../agente/chat/tools.js";
import { MAX_RESULT, MAX_ROUNDS } from "../agente/chat/turn.js";
import { renderMarkdown } from "../agente/chat/markdown.js";
import { siteTools } from "../agente/sitio.js";
import { ABOUT, ANSWER_STEPS, LANGUAGE_RULE, TEACH_STEPS, catalogOf } from "../docs/chat/datos.js";

const PAGES = {
  "_sidebar.md": "* [Inicio](/README.md)\n* Referencia\n  * [stepper](/componentes/stepper.md)\n",
  "README.md": "# docs-site\n\nSitios de docs sin build.\n",
  "componentes/stepper.md": "# stepper\n\nUn paso a la vez.\n\n## Cómo se usa\n\nMarcá una lista con `<!-- as: stepper -->`.\n",
};
const site = siteTools({ name: "mem", text: async (p) => PAGES[p] ?? null });

/** A fake UI SDK agent that records what it was asked to do. */
function fakeAgent() {
  const done = [];
  const tool = (name) => ({ name, description: `${name} on the page`, inputSchema: { type: "object", properties: {} } });
  return {
    done,
    tools: [tool("snapshot"), tool("query"), tool("act")],
    snapshot: async () => ({ components: [{ ref: "c1", kind: "tree", label: "Mapa" }] }),
    query: async () => ({ found: [] }),
    act: async (input) => { done.push(input); return { changed: input.steps.length }; },
  };
}

/**
 * A fake OpenAI endpoint: answers each request with the next reply of the script and keeps every
 * request it got. A reply can be a function of the request.
 */
async function fakeEndpoint(script) {
  const requests = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const request = JSON.parse(body);
    requests.push(request);
    let next = script.shift() ?? { status: 500, error: "script ran out" };
    if (typeof next === "function") next = next(request);
    res.writeHead(next.status ?? 200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(next.error ? { error: { message: next.error } } : { choices: [{ message: next }] }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${server.address().port}/api/chat`;
  return { url, requests, close: () => new Promise((resolve) => server.close(resolve)) };
}

const toolCall = (id, name, args) => ({ id, type: "function", function: { name, arguments: JSON.stringify(args) } });

/** The chat this site's docs build (docs/chat/plugin.js), over the pages above. */
function docsChat(endpoint = "http://127.0.0.1:1/api/chat") {
  return Chat.forSite(site)
    .through(endpoint).model("gemini-4-neon")
    .role(Role.named("docs-site").about(ABOUT).rule(LANGUAGE_RULE))
    .mode(Mode.answer(ANSWER_STEPS).label("Responder"))
    .mode(Mode.teach(TEACH_STEPS).label("Enseñar"))
    .knows(async () => Context.catalog(catalogOf((await site.call("pages")).pages)));
}

test("the builder names everything a chat still needs", () => {
  assert.throws(() => Chat.forSite(site).on("README.md"),
    /missing: through\(endpoint\), model\(id\), role\(Role\.named\(…\)\), at least one mode/);
  assert.throws(() => Chat.forSite(site).through("/api/chat").model("m").role(Role.named("x")).on("README.md"), /at least one mode/);
  assert.throws(() => Chat.forSite({}).on("README.md"), /Chat\.forSite\(siteTools\(source\)\)/);
});

test("every builder call returns a new chat and leaves the old one as it was", () => {
  const bare = Chat.forSite(site);
  const named = bare.role(Role.named("a"));
  assert.notEqual(bare, named);
  assert.throws(() => bare.through("/x").model("m").mode(Mode.answer("s")).on("README.md"), /role/);
  const role = Role.named("a");
  assert.notEqual(role.about("x"), role);
  assert.equal(role.toJSON().about, "");
  assert.throws(() => docsChat().mode(Mode.answer("again")), /Mode "answer" is already there/);
  assert.deepEqual(docsChat().modes, [{ id: "answer", label: "Responder" }, { id: "teach", label: "Enseñar" }]);
});

test("a rule comes with its tool: no page agent, no act rule; read brings the quoting rule", async () => {
  const withoutPage = await docsChat().systemPrompt({ page: "README.md", mode: "answer" });
  const withPage = await docsChat().onPage(fakeAgent()).systemPrompt({ page: "README.md", mode: "answer" });
  for (const rule of [...TOOL_RULES.read, ...TOOL_RULES.pages]) {
    assert.ok(withoutPage.includes(rule), `missing: ${rule}`);
  }
  for (const rule of TOOL_RULES.act) {
    assert.ok(!withoutPage.includes(rule), `act rule without a page agent: ${rule}`);
    assert.ok(withPage.includes(rule), `act rule missing with a page agent: ${rule}`);
  }
  // A site with only a page agent and no read: no quoting rule.
  const noRead = { tools: [{ name: "pages", description: "", inputSchema: {} }], call: () => ({}) };
  const bare = await Chat.forSite(noRead).role(Role.named("x")).mode(Mode.answer("s")).systemPrompt({ page: "a.md", mode: "answer" });
  assert.ok(!bare.includes(TOOL_RULES.read[0]));
  assert.ok(!bare.includes("read it with read"));
});

test("the prompt goes role, rules, catalog, profile, mode, page; the profile only when the site gives one", async () => {
  const prompt = await docsChat().systemPrompt({ page: "componentes/stepper.md", mode: "teach" });
  const at = (text) => prompt.indexOf(text);
  assert.ok(at("ROLE:") === 0);
  assert.ok(at("RULES:") < at("CATALOG") && at("CATALOG") < at("MODE: ENSEÑAR") && at("MODE: ENSEÑAR") < at("CURRENT PAGE: componentes/stepper.md"));
  assert.ok(prompt.includes("componentes/stepper.md — stepper · Referencia"));
  assert.ok(prompt.includes(LANGUAGE_RULE));
  assert.ok(prompt.includes("No PROFILE: make no claims"));
  assert.ok(!prompt.includes("PROFILE (the reader's own work"));

  const withProfile = await docsChat().knows(Context.catalog(["a.md — A"]).profile("Works on ontologyLearning."))
    .systemPrompt({ page: "a.md", mode: "answer" });
  assert.ok(withProfile.indexOf("CATALOG") < withProfile.indexOf("PROFILE (the reader's own work; private):\nWorks on ontologyLearning."));
  assert.ok(withProfile.includes("PROFILE present → TIE"));
  assert.ok(!withProfile.includes("No PROFILE"));
  assert.ok((await docsChat().knows(Context.profile("Only a profile.")).systemPrompt({ page: "a.md", mode: "answer" })).includes("Only a profile."));
});

test("knows(fn) loads at the first question, once, and tries again after a failure", async () => {
  let calls = 0;
  const chat = docsChat().knows(async () => {
    calls += 1;
    if (calls === 1) throw new Error("the site's lists did not load");
    return Context.catalog(["x.md — X"]);
  });
  assert.equal(calls, 0, "nothing loads when the chat is built");
  await assert.rejects(chat.systemPrompt({ page: "x.md", mode: "answer" }), /did not load/);
  assert.ok((await chat.systemPrompt({ page: "x.md", mode: "answer" })).includes("x.md — X"));
  await chat.systemPrompt({ page: "x.md", mode: "teach" });
  assert.equal(calls, 2);
});

test("a turn reads a page, sends the result back under the same id, and answers", async () => {
  const id = "call_1::thoughtSignature=abc+/=";
  const endpoint = await fakeEndpoint([
    { content: null, tool_calls: [toolCall(id, "read", { page: "componentes/stepper.md", section: "Cómo se usa" })] },
    { content: "Usá [stepper](#/componentes/stepper): \"Marcá una lista\"." },
  ]);
  try {
    const conversation = docsChat(endpoint.url).on("componentes/stepper.md");
    const seen = [];
    const reply = await conversation.ask("¿Cómo uso el stepper?", { onToolCall: (c) => seen.push(c.name) });
    assert.equal(reply.text, "Usá [stepper](#/componentes/stepper): \"Marcá una lista\".");
    assert.deepEqual(seen, ["read"]);
    assert.match(reply.toolCalls[0].result.text, /Marcá una lista/);

    const [first, second] = endpoint.requests;
    assert.equal(first.model, "gemini-4-neon");
    assert.deepEqual(first.tools.map((t) => t.function.name), ["pages", "read"]);
    assert.equal(first.messages[0].role, "system");
    assert.match(first.messages[0].content, /CURRENT PAGE: componentes\/stepper\.md/);
    const toolMessage = second.messages.find((m) => m.role === "tool");
    assert.equal(toolMessage.tool_call_id, id, "the id goes back exactly as it came");
    assert.equal(second.messages.find((m) => m.tool_calls).tool_calls[0].id, id);
  } finally {
    await endpoint.close();
  }
});

test("the next turn carries the page the reader moved to and the mode they picked, and the earlier turn", async () => {
  const endpoint = await fakeEndpoint([{ content: "uno" }, { content: "dos" }]);
  try {
    const conversation = docsChat(endpoint.url).on("README.md");
    await conversation.ask("primera");
    conversation.movedTo("componentes/stepper.md").switchMode("teach");
    await conversation.ask("segunda");
    const last = endpoint.requests[1];
    assert.match(last.messages[0].content, /MODE: ENSEÑAR[\s\S]*CURRENT PAGE: componentes\/stepper\.md/);
    assert.deepEqual(last.messages.slice(1).map((m) => [m.role, m.content]),
      [["user", "primera"], ["assistant", "uno"], ["user", "segunda"]]);
    assert.throws(() => conversation.switchMode("debate"), /No mode "debate". Modes: answer, teach/);
    assert.deepEqual(conversation.transcript().map((t) => t.role), ["user", "assistant", "user", "assistant"]);
    assert.equal(conversation.transcript()[2].page, "componentes/stepper.md");
  } finally {
    await endpoint.close();
  }
});

test("act runs on the page agent; a site tool with the same name wins", async () => {
  const agent = fakeAgent();
  const endpoint = await fakeEndpoint([
    { content: null, tool_calls: [toolCall("s", "snapshot", {}), toolCall("a", "act", { steps: [{ ref: "c1", action: "expand", args: ["1"] }] })] },
    { content: "Abrí la primera rama." },
  ]);
  try {
    const reply = await docsChat(endpoint.url).onPage(agent).on("componentes/outline-map.md").ask("Abrí la primera rama");
    assert.deepEqual(reply.toolCalls.map((c) => c.name), ["snapshot", "act"]);
    assert.deepEqual(agent.done, [{ steps: [{ ref: "c1", action: "expand", args: ["1"] }] }]);
    assert.deepEqual(endpoint.requests[0].tools.map((t) => t.function.name), ["pages", "read", "snapshot", "query", "act"]);
  } finally {
    await endpoint.close();
  }
  const clash = { ...fakeAgent(), tools: [{ name: "read", description: "page read" }, { name: "act", description: "" }], read: () => ({ from: "page" }) };
  const box = toolbox(site, clash);
  assert.deepEqual(box.names, ["pages", "read", "act"]);
  assert.equal((await box.call("read", { page: "README.md" })).page, "README.md", "the site's read answered");
});

test("a tool that fails or does not exist goes back to the model as an error, not a broken turn", async () => {
  const endpoint = await fakeEndpoint([
    { content: null, tool_calls: [toolCall("x", "delete_everything", {}), toolCall("y", "read", { page: "no-such.md" })] },
    (request) => ({ content: request.messages.filter((m) => m.role === "tool").map((m) => m.content).join(" | ") }),
  ]);
  try {
    const reply = await docsChat(endpoint.url).on("README.md").ask("?");
    assert.match(reply.text, /No tool \\"delete_everything\\". Tools: pages, read/);
    assert.match(reply.text, /No page \\"no-such.md\\"/);
  } finally {
    await endpoint.close();
  }
});

test("a long result is cut before it goes back", async () => {
  const big = { tools: [{ name: "read", description: "", inputSchema: {} }], call: () => ({ text: "x".repeat(MAX_RESULT * 2) }) };
  const endpoint = await fakeEndpoint([{ content: null, tool_calls: [toolCall("r", "read", {})] }, { content: "ok" }]);
  try {
    await Chat.forSite(big).through(endpoint.url).model("m").role(Role.named("x")).mode(Mode.answer("s")).on("a.md").ask("?");
    const sent = endpoint.requests[1].messages.find((m) => m.role === "tool").content;
    assert.ok(sent.length < MAX_RESULT + 100);
    assert.match(sent, /cut at 14000 characters/);
  } finally {
    await endpoint.close();
  }
});

test("a failed turn keeps nothing of itself: not on a server error, not after too many rounds", async () => {
  const forever = () => ({ content: null, tool_calls: [toolCall("p", "pages", {})] });
  const endpoint = await fakeEndpoint([
    { content: "first answer" },
    { status: 503, error: "The chat is off: this deployment has no LLM_ENDPOINT_TOKEN." },
    ...Array.from({ length: MAX_ROUNDS }, () => forever),
    { content: "back" },
  ]);
  try {
    const conversation = docsChat(endpoint.url).on("README.md");
    await conversation.ask("one");
    await assert.rejects(conversation.ask("two"), /The chat is off/);
    await assert.rejects(conversation.ask("three"), new RegExp(`stopped after ${MAX_ROUNDS} rounds`));
    await conversation.ask("four");
    const last = endpoint.requests.at(-1);
    assert.deepEqual(last.messages.slice(1).map((m) => m.content), ["one", "first answer", "four"]);
    assert.deepEqual(conversation.transcript().filter((t) => t.role === "error").length, 2);
  } finally {
    await endpoint.close();
  }
});

test("a second question while one is being answered is refused", async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const server = createServer(async (req, res) => {
    for await (const _ of req);
    await gate;
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message: { content: "ok" } }] }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const conversation = docsChat(`http://127.0.0.1:${server.address().port}/api/chat`).on("README.md");
    const first = conversation.ask("one");
    const second = conversation.ask("two");
    release();
    await assert.rejects(second, /still being answered/);
    assert.equal((await first).text, "ok");
  } finally {
    release();
    await new Promise((resolve) => server.close(resolve));
  }
});

test("an answer is drawn escaped, and links open only this site or https", () => {
  const html = renderMarkdown("Mirá [stepper](#/componentes/stepper), [x](javascript:alert(1)) y <script>alert(1)</script>\n\n1. uno\n  - sub");
  assert.match(html, /<a href="#\/componentes\/stepper">stepper<\/a>/);
  assert.ok(!html.includes("javascript:"));
  assert.ok(!html.includes("<script>"));
  assert.match(html, /<ul class="companion-sub">/);
});

test("an answer draws tables, longer fences, diffs and list items that go on", () => {
  const table = renderMarkdown("Mirá:\n| Pan | `a|b` |\n|---|:-:|\n| <b>rye</b> | **2** |\n\nfin");
  assert.match(table, /<p>Mirá:<\/p>.*<th>Pan<\/th><th><code>a\|b<\/code><\/th>.*<td>&lt;b&gt;rye&lt;\/b&gt;<\/td><td><strong>2<\/strong><\/td>.*<p>fin<\/p>/);
  const diff = renderMarkdown("````diff\n--- a.md\n+```js\n-<i>\n igual\n```\n````\nfuera");
  assert.match(diff, /md-file">--- a\.md<.*\n<span class="md-add">\+```js<.*\n<span class="md-del">-&lt;i&gt;<.*\n igual\n```<\/code><\/pre><p>fuera<\/p>/);
  assert.equal(renderMarkdown("> uno\n>\n> **dos**"), "<blockquote><p>uno</p><p><strong>dos</strong></p></blockquote>");
  assert.match(renderMarkdown("- a:\n  ```js\n  if (x)\n    y\n  ```"), /<pre><code>if \(x\)\n  y<\/code>/);
  assert.match(renderMarkdown("  # sangrado"), /data-level="1"><strong>sangrado</);
  assert.match(renderMarkdown("- uno\n  sigue\n- dos"), /<li>uno sigue<\/li><li>dos<\/li>/);
  assert.match(renderMarkdown("a | b\nno es tabla"), /^<p>a \| b no es tabla<\/p>$/);
});
