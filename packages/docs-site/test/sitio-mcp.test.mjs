// The read-only site server (bin/mcp.mjs over agente/sitio.js): `pages` lists the sidebar, `read`
// reads any page with the browser's own answer, from a folder or from a published site, and the
// server speaks MCP to a real client process.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, mkdir, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { pageName, pagesOf, siteTools } from "../agente/sitio.js";
import { folderSource } from "../agente/fuentes/carpeta.mjs";
import { urlSource } from "../agente/fuentes/url.js";
import { answer, readTool } from "../plugins/page-text.js";

const DOCS = fileURLToPath(new URL("../docs/", import.meta.url));
const SERVER = fileURLToPath(new URL("../bin/mcp.mjs", import.meta.url));

/** A source made of a few pages in memory. */
const memory = (pages, extra = {}) => ({ name: "mem", text: async (p) => pages[p] ?? null, ...extra });

test("a page has one name, the one Docsify gives the page shown", () => {
  for (const [written, name] of [
    [undefined, "README.md"], ["", "README.md"], ["/", "README.md"], ["#/", "README.md"],
    ["prs/59", "prs/59.md"], ["/prs/59", "prs/59.md"], ["#/prs/59", "prs/59.md"], ["prs/59.md", "prs/59.md"],
    ["prs/59.md?id=tests", "prs/59.md"], ["/prs/59#tests", "prs/59.md"], ["ui-sdk/", "ui-sdk/README.md"],
  ]) assert.equal(pageName(written, "README.md"), name, String(written));
  assert.equal(pageName("", "bin/SCRIPTS.md"), "bin/SCRIPTS.md");
});

test("pages come from the sidebar in order, with the group they sit in", () => {
  const sidebar = [
    "<!-- * [hidden](/hidden.md) -->",
    "* [Home](/README.md)",
    "* Guides",
    "  * [One](/one.md)",
    "  * Deeper",
    "    * [Two](two)",
    "* [GitHub](https://github.com/x/y)",
    "* [One again](/one.md?id=x)",
    "- [Three](/three/)",
    "* 1\\. Start here",
    "  * [/a\\_b](/four.md)",
  ].join("\n");
  assert.deepEqual(pagesOf(sidebar, "README.md"), [
    { page: "README.md", title: "Home" },
    { page: "one.md", title: "One", group: "Guides" },
    { page: "two.md", title: "Two", group: "Guides / Deeper" },
    { page: "three/README.md", title: "Three" },
    { page: "four.md", title: "/a_b", group: "1. Start here" },
  ]);
});

test("read gives the browser's own answer, for any page, with home by default", async () => {
  const pages = { "README.md": "# Home\n\nHi.\n\n## A\n\nText of A.", "x/y.md": "Top <dfn data-tip=\"d\">T</dfn>\n\n## B\n\nB." };
  const site = siteTools(memory(pages));
  assert.deepEqual(await site.call("read"), answer({ markdown: pages["README.md"], file: "README.md" }));
  assert.deepEqual(await site.call("read", { page: "#/x/y", section: "b" }), answer({ markdown: pages["x/y.md"], file: "x/y.md" }, { section: "b" }));
  assert.equal((await site.call("read", { page: "x/y" })).page, "x/y.md");
  assert.match((await site.call("read", { section: "nope" })).error, /No section "nope"/);
  assert.deepEqual(await site.call("read", { page: "missing" }), { error: 'No page "missing". Call pages to list them.' });
  assert.throws(() => site.call("act"), /No tool "act"/);
});

test("the tools: pages, and the browser's read with a page added", () => {
  const [pages, read] = siteTools(memory({})).tools;
  const browser = readTool().tool;
  assert.equal(pages.name, "pages");
  assert.equal(read.name, browser.name);
  assert.ok(read.description.startsWith(browser.description));
  assert.deepEqual(read.inputSchema.properties, { page: { type: "string" }, ...browser.inputSchema.properties });
  // Both only read, so a client like Codex calls them without asking for approval.
  for (const tool of [pages, read]) assert.deepEqual(tool.annotations, { readOnlyHint: true }, tool.name);
});

test("pages lists what the folder has beyond the sidebar, but not the sidebar itself", async () => {
  const sidebar = "* [Home](/README.md)\n* [A](/a.md)";
  const site = siteTools(memory({ "_sidebar.md": sidebar }, { list: async () => ["README.md", "_sidebar.md", "a.md", "b.md", "x/_navbar.md"] }));
  assert.deepEqual(await site.call("pages"), {
    site: "mem",
    home: "README.md",
    pages: [{ page: "README.md", title: "Home" }, { page: "a.md", title: "A" }, { page: "b.md", title: "b.md" }],
  });
  // A published site without a sidebar has at least its home.
  assert.deepEqual((await siteTools(memory({})).call("pages")).pages, [{ page: "README.md", title: "README.md" }]);
});

test("a folder gives only its own .md files: no hidden files, no way out, no link outside", async () => {
  const outside = await mkdtemp(join(tmpdir(), "fuera-"));
  await writeFile(join(outside, "secret.md"), "secret");
  const root = await mkdtemp(join(tmpdir(), "sitio-"));
  await mkdir(join(root, "sub"));
  await mkdir(join(root, ".git"));
  await writeFile(join(root, "README.md"), "# Home");
  await writeFile(join(root, "sub", "page.md"), "# Sub");
  await writeFile(join(root, ".git", "x.md"), "hidden");
  await writeFile(join(root, "data.json"), "{}");
  await symlink(join(outside, "secret.md"), join(root, "leak.md"));
  const source = folderSource(root);
  assert.deepEqual(await source.list(), ["README.md", "sub/page.md"]);
  assert.equal(await source.text("sub/page.md"), "# Sub");
  for (const page of ["../" + outside.split("/").pop() + "/secret.md", "leak.md", ".git/x.md", "data.json", "/etc/passwd"]) {
    assert.equal(await source.text(page), null, page);
  }
});

test("the repo's docs: every page of the sidebar reads", async () => {
  const site = siteTools(folderSource(DOCS));
  const { pages } = await site.call("pages");
  assert.ok(pages.some((p) => p.page === "prs/59.md" && p.group === "Explicación"));
  for (const { page } of pages) assert.equal((await site.call("read", { page })).page, page);
});

test("a published site: 404 is no page, a failure says so, HTML is no page, nothing outside the site", async () => {
  const asked = [];
  const answers = {
    "https://s.test/docs/a.md": [200, "text/markdown", "# A"],
    "https://s.test/docs/down.md": [503, "text/plain", "busy"],
    "https://s.test/docs/spa.md": [200, "text/html", "<!DOCTYPE html><html>"],
  };
  const fake = async (url, { headers }) => {
    asked.push(url);
    assert.deepEqual(headers, { "X-Token": "t" });
    const [status, type, body] = answers[url] ?? [404, "text/plain", "nope"];
    return new Response(body, { status, headers: { "content-type": type } });
  };
  const source = urlSource("https://s.test/docs", { headers: { "X-Token": "t" }, fetch: fake });
  assert.equal(source.name, "https://s.test/docs/");
  assert.equal(await source.text("a.md"), "# A");
  assert.equal(await source.text("b.md"), null);
  assert.equal(await source.text("spa.md"), null);
  await assert.rejects(source.text("down.md"), /answered 503/);
  for (const page of ["../other.md", "https://evil.test/a.md", "//evil.test/a.md", "a.json"]) assert.equal(await source.text(page), null, page);
  assert.deepEqual(asked, ["https://s.test/docs/a.md", "https://s.test/docs/b.md", "https://s.test/docs/spa.md", "https://s.test/docs/down.md"]);
});

/** Runs the server as an MCP client would and returns its answers by id. */
async function talk(where, messages, flags = []) {
  const child = spawn(process.execPath, [SERVER, where, ...flags], { stdio: ["pipe", "pipe", "pipe"] });
  let out = "";
  child.stdout.on("data", (d) => (out += d));
  child.stdin.end(messages.map((m) => (typeof m === "string" ? m : JSON.stringify({ jsonrpc: "2.0", ...m }))).join("\n") + "\n");
  const code = await new Promise((done) => child.on("close", done));
  assert.equal(code, 0, "the server ends when its input ends");
  return Object.fromEntries(out.trim().split("\n").map((l) => JSON.parse(l)).map((m) => [m.id, m]));
}

const SESSION = [
  { id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } } },
  { method: "notifications/initialized" },
  { id: 2, method: "tools/list" },
  { id: 3, method: "tools/call", params: { name: "pages", arguments: {} } },
  { id: 4, method: "tools/call", params: { name: "read", arguments: { page: "prs/59", section: "Tests" } } },
  { id: 5, method: "tools/call", params: { name: "read", arguments: { page: "../package.json" } } },
  "not json",
  { id: 6, method: "resources/list" },
  { id: 7, method: "ping" },
];

/** What every session must answer, wherever the site lives. */
function checkSession(answers, site) {
  assert.equal(answers[1].result.protocolVersion, "2025-06-18");
  assert.deepEqual(answers[1].result.capabilities, { tools: {} });
  assert.deepEqual(answers[2].result.tools.map((t) => t.name), ["pages", "read"]);
  const pages = JSON.parse(answers[3].result.content[0].text);
  assert.equal(pages.site, site);
  assert.ok(pages.pages.some((p) => p.page === "prs/59.md"));
  const read = JSON.parse(answers[4].result.content[0].text);
  assert.equal(read.page, "prs/59.md");
  assert.equal(read.section, "Tests");
  assert.equal(answers[4].result.isError, undefined);
  assert.equal(answers[5].result.isError, true);
  assert.match(JSON.parse(answers[5].result.content[0].text).error, /No page/);
  assert.equal(answers[null].error.code, -32700);
  assert.equal(answers[6].error.code, -32601);
  assert.deepEqual(answers[7].result, {});
}

test("over MCP, from a folder", async () => {
  checkSession(await talk(DOCS, SESSION), "docs");
});

test("over MCP, from a site on the web (served here)", async () => {
  const folder = folderSource(DOCS);
  const server = createServer(async (req, res) => {
    const markdown = await folder.text(decodeURIComponent(new URL(req.url, "http://x").pathname.slice(1)));
    res.writeHead(markdown === null ? 404 : 200, { "content-type": "text/markdown" }).end(markdown ?? "");
  });
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
  const base = `http://127.0.0.1:${server.address().port}/`;
  try {
    checkSession(await talk(base, SESSION), base);
  } finally {
    server.close();
  }
});

test("over MCP, from a private site: --header carries the login, and without it the error says so", async () => {
  const server = createServer((req, res) => {
    if (req.headers["x-exedev-authorization"] !== "Bearer secreto") return res.writeHead(401).end("login");
    res.writeHead(200, { "content-type": "text/markdown" }).end(req.url === "/_sidebar.md" ? "* [Home](/README.md)" : "# Home");
  });
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const call = [{ id: 1, method: "tools/call", params: { name: "pages", arguments: {} } }];
  try {
    const open = await talk(base, call, ["--header", "X-Exedev-Authorization: Bearer secreto"]);
    assert.deepEqual(JSON.parse(open[1].result.content[0].text).pages, [{ page: "README.md", title: "Home" }]);
    const closed = await talk(base, call);
    assert.equal(closed[1].result.isError, true);
    assert.match(closed[1].result.content[0].text, /answered 401: the site asks for a login \(docs-mcp --header\)/);
  } finally {
    server.close();
  }
});

test("the CLI takes one folder or URL", async () => {
  for (const args of [[], ["a", "b"], ["/no/such/folder"], [DOCS, "--header", "X: y"], ["https://x.test", "--header", "sin-dos-puntos"]]) {
    const child = spawn(process.execPath, [SERVER, ...args], { stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    child.stderr.on("data", (d) => (err += d));
    assert.equal(await new Promise((done) => child.on("close", done)), 2);
    assert.match(err, /uso: docs-mcp/);
  }
});
