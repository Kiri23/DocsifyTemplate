// A whole docs site for an AI agent, read-only and without a browser: `pages` lists the pages of the
// sidebar and `read` reads any of them, with the same answer the page's own `read` gives in the
// browser (plugins/page-text.js). It only needs a place to get Markdown from, a "source": a folder
// (fuentes/carpeta.mjs, Node) or a published site (fuentes/url.js, also works in a browser).
//
// bin/mcp.mjs offers these two tools over MCP; a chat in the browser can call them directly.
import { answer, readTool } from "../plugins/page-text.js";

/**
 * A page as the site names it, from whatever an agent writes: "prs/59", "/prs/59", "#/prs/59",
 * "prs/59.md?id=x" all become "prs/59.md"; a folder ("ui-sdk/") is its README, and nothing is home.
 * The same name Docsify gives the page shown, so the browser's `read` and this one agree.
 * @param {string | undefined} written
 * @param {string} home
 */
export function pageName(written, home) {
  let page = (written ?? "").trim().replace(/^#/, "").split(/[?#]/)[0].replace(/^\/+/, "");
  if (page === "") return home;
  if (page.endsWith("/")) return `${page}README.md`;
  return page.endsWith(".md") ? page : `${page}.md`;
}

/**
 * The pages a sidebar links to, in its order. A list item without a link is a group; a page
 * carries the groups it sits in ("Tutoriales", or "A / B" when nested). Links to other sites are
 * not pages of this one.
 * @param {string} sidebar the Markdown of _sidebar.md
 * @param {string} home
 * @returns {{ page: string, title: string, group?: string }[]}
 */
export function pagesOf(sidebar, home) {
  const pages = [];
  const seen = new Set();
  const open = []; // the items above the current one: { indent, text }
  const prose = sidebar.replace(/<!--[\s\S]*?-->/g, "");
  for (const line of prose.split("\n")) {
    const item = /^(\s*)[*+-]\s+(.*)$/.exec(line);
    if (!item) continue;
    const indent = item[1].replace(/\t/g, "  ").length;
    while (open.length && open.at(-1).indent >= indent) open.pop();
    const link = /\[([^\]]+)\]\(\s*([^)\s]+)/.exec(item[2]);
    const text = unescape(link ? link[1] : item[2]);
    const group = open.map((o) => o.text).join(" / ");
    open.push({ indent, text });
    if (!link || /^[a-z][a-z0-9+.-]*:/i.test(link[2])) continue;
    const page = pageName(link[2], home);
    if (seen.has(page)) continue;
    seen.add(page);
    pages.push(group ? { page, title: text, group } : { page, title: text });
  }
  return pages;
}

/** A sidebar text as it reads: "1\\. Start here" is "1. Start here". */
const unescape = (text) => text.replace(/\\([\\`*_{}[\]()#+\-.!|])/g, "$1").trim();

// The tools only read: a client (Codex, for one) may call them without asking each time.
const READ_ONLY = { readOnlyHint: true };

const PAGES_TOOL = {
  name: "pages",
  description: "Lists the pages of the docs site, as its sidebar shows them: each with its `page` name, its title and the sidebar group it sits in. Pass a `page` to `read` to read it.",
  inputSchema: { type: "object", properties: {} },
  annotations: READ_ONLY,
};

const READ_TOOL = (() => {
  const { tool } = readTool();
  return {
    ...tool,
    description: `${tool.description} \`page\` picks the page (a name from \`pages\`, always from the root of the site, like "prs/59.md"); without it, the current page, which for a whole site is its home.`,
    inputSchema: { ...tool.inputSchema, properties: { page: { type: "string" }, ...tool.inputSchema.properties } },
    annotations: READ_ONLY,
  };
})();

/**
 * The two tools over a source of Markdown.
 * @param {{ name: string, text(page: string): Promise<string | null>, list?(): Promise<string[]> }} source
 *   `text` gives a page's Markdown, or null when the site has no such page (and throws when it
 *   can't tell); `list`, if the source can, every page it has.
 * @param {{ home?: string }} [options] the page the site opens on
 */
export function siteTools(source, { home = "README.md" } = {}) {
  const pages = async () => {
    const sidebar = await source.text("_sidebar.md");
    const listed = sidebar === null ? [] : pagesOf(sidebar, home);
    const known = new Set(listed.map((p) => p.page));
    // Pages the folder has but the sidebar doesn't name: `read` reads them too, so they are listed.
    const rest = (await source.list?.()) ?? (sidebar === null ? [home] : []);
    for (const page of rest) {
      if (known.has(page) || /(^|\/)_(sidebar|navbar|coverpage)\.md$/.test(page)) continue;
      known.add(page);
      listed.push({ page, title: page });
    }
    return { site: source.name, home, pages: listed };
  };

  const read = async ({ page, section } = {}) => {
    const name = pageName(page, home);
    const markdown = await source.text(name);
    if (markdown === null) return { error: `No page "${page ?? name}". Call pages to list them.` };
    return answer({ markdown, file: name }, section === undefined ? {} : { section });
  };

  return {
    tools: [PAGES_TOOL, READ_TOOL],
    /** Runs a tool by name, as an MCP client or a chat calls it. */
    call: (name, input = {}) => {
      if (name === "pages") return pages();
      if (name === "read") return read(input);
      throw new Error(`No tool "${name}". Tools: pages, read.`);
    },
  };
}
