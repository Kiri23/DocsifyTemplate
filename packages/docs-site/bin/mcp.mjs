#!/usr/bin/env node
// A docs site as a read-only MCP server, without a browser: an agent (Claude Code, Codex) lists the
// pages of its sidebar with `pages` and reads any of them with `read`, the same `read` the page
// gives in the browser. It points at a docs folder or at a published site. The tools live in
// agente/sitio.js; this file only speaks MCP over stdin/stdout, one JSON per line.
//
//   node packages/docs-site/bin/mcp.mjs packages/docs-site/docs
//   node packages/docs-site/bin/mcp.mjs https://doctemplate.kiri231.com
//   node packages/docs-site/bin/mcp.mjs https://pstack-skills.exe.xyz --header "X-Exedev-Authorization: Bearer <token>"
//   claude mcp add docs -- npx -y --package=https://codeload.github.com/Kiri23/DocsifyTemplate/tar.gz/<sha> docs-mcp https://doctemplate.kiri231.com
//
// agente/pagina_mcp.py is the other server: one page in Chromium, with UI SDK's snapshot, query and act.
import { existsSync, statSync } from "node:fs";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import { siteTools } from "../agente/sitio.js";
import { folderSource } from "../agente/fuentes/carpeta.mjs";
import { urlSource } from "../agente/fuentes/url.js";

// The MCP versions this server speaks, newest first.
const VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const USAGE = 'uso: docs-mcp <carpeta|url> [--home README.md] [--header "Nombre: valor"]…';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { home: { type: "string", default: "README.md" }, header: { type: "string", multiple: true, default: [] } },
});
if (positionals.length !== 1) fail(USAGE);
const [where] = positionals;
const isUrl = /^https?:\/\//i.test(where);
if (!isUrl && !(existsSync(where) && statSync(where).isDirectory())) fail(`${where} no es una carpeta ni una URL http(s)\n${USAGE}`);
if (!isUrl && values.header.length) fail(`--header va con una URL, no con una carpeta\n${USAGE}`);
// What every request to the site carries, like the token of a private exe.dev site.
const headers = Object.fromEntries(values.header.map((line) => {
  const colon = line.indexOf(":");
  if (colon < 1) fail(`--header "${line}" tiene que ser "Nombre: valor"\n${USAGE}`);
  return [line.slice(0, colon).trim(), line.slice(colon + 1).trim()];
}));
const site = siteTools(isUrl ? urlSource(where, { headers }) : folderSource(where), { home: values.home });

/** What the server answers to one request. */
async function answer(method, params) {
  if (method === "initialize") {
    return {
      protocolVersion: VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : VERSIONS[0],
      capabilities: { tools: {} },
      serverInfo: { name: "docs-mcp", version: "1.0.0" },
    };
  }
  if (method === "ping") return {};
  if (method === "tools/list") return { tools: site.tools };
  if (method === "tools/call") {
    try {
      const out = await site.call(params.name, params.arguments ?? {});
      // `error` in the answer (no such page or section) is also MCP's sign of a failed call.
      return { content: [{ type: "text", text: JSON.stringify(out) }], ...(out.error ? { isError: true } : {}) };
    } catch (error) {
      return { content: [{ type: "text", text: error.message }], isError: true };
    }
  }
  throw Object.assign(new Error(`no method ${method}`), { code: -32601 });
}

// Each request is answered when ready, so a slow page doesn't hold back a ping.
const pending = new Set();
const lines = createInterface({ input: process.stdin });
lines.on("line", (line) => {
  if (!line.trim()) return;
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return reply({ id: null, error: { code: -32700, message: "not JSON" } });
  }
  if (message.id === undefined) return; // a notification, like notifications/initialized
  const job = answer(message.method, message.params ?? {})
    .then((result) => reply({ id: message.id, result }))
    .catch((error) => reply({ id: message.id, error: { code: error.code ?? -32603, message: error.message } }))
    .finally(() => pending.delete(job));
  pending.add(job);
});
lines.on("close", async () => {
  await Promise.all(pending);
  process.exit(0);
});

function reply(message) {
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
}

function fail(text) {
  console.error(text);
  process.exit(2);
}
