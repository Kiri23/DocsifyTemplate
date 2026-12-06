// A docs folder as a source of Markdown for agente/sitio.js. A page is looked up among the folder's
// own .md files (bin/lib/files.mjs, the same list serve.mjs serves), never turned into a path.
import { readFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { filesUnder } from "../../bin/lib/files.mjs";

/** @param {string} folder */
export function folderSource(folder) {
  const root = resolve(folder);
  // Read again on every call: the folder may change while the agent reads it.
  const markdown = async () => new Map([...(await filesUnder(root, ""))].filter(([page]) => page.endsWith(".md")));
  return {
    name: basename(root),
    async text(page) {
      const path = (await markdown()).get(page);
      return path === undefined ? null : readFile(path, "utf8");
    },
    async list() {
      return [...(await markdown()).keys()].sort();
    },
  };
}
