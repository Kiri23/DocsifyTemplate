// A published docs site as a source of Markdown for agente/sitio.js: it asks the site for each
// page, as Docsify does in the browser. Works in Node and in a browser (the site must allow it).

/**
 * @param {string} base the site's address, like "https://doctemplate.kiri231.com"
 * @param {{ headers?: Record<string, string>, fetch?: typeof fetch }} [options] what to send with
 *   each request (the login of a private site, like exe.dev's token) and how to ask (tests pass their own)
 */
export function urlSource(base, { headers = {}, fetch: get = fetch } = {}) {
  const root = new URL(base.endsWith("/") ? base : `${base}/`);
  return {
    name: root.href,
    /** A page's Markdown, null when the site has no such page; throws when the site can't be reached. */
    async text(page) {
      const url = new URL(page, root);
      // Only pages of this site: "../" or another host is not one of its pages.
      if (url.origin !== root.origin || !url.pathname.startsWith(root.pathname) || !url.pathname.endsWith(".md")) return null;
      const response = await get(url.href, { headers });
      if (response.status === 404 || response.status === 410) return null;
      if (response.status === 401 || response.status === 403) throw new Error(`${url.href} answered ${response.status}: the site asks for a login (docs-mcp --header)`);
      if (!response.ok) throw new Error(`${url.href} answered ${response.status}`);
      const body = await response.text();
      // A host that answers every path with its HTML page (an app's fallback) has no such page.
      if (/html/i.test(response.headers.get("content-type") ?? "") || /^\s*<!doctype html/i.test(body)) return null;
      return body;
    },
  };
}
