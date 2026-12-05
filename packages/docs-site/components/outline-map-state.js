// What the outline map (components/outline-map.js) remembers: which branches are open, in the URL
// (#/page?open=guides,reference/feature) and in the tab, so a reload, the Back button and a shared
// link find the map as it was left; and, coming back from a page opened from the map, the row it
// was left from and how far down the page was.
//
// The tree itself (`ui-tree`) owns what is open; this file only listens to it (`expandedchange`)
// and gives it where to start (`default-expanded`). Two maps on one page share the same `open`:
// each one reads the ids it knows and keeps the others'. It runs in the browser only: in Node the
// map starts closed.

const PARAM = "open";

/** The branches open when the map is drawn: the URL first, then what this tab had last. */
export function openAtStart(nodes) {
  if (!globalThis.location || !globalThis.sessionStorage) return [];
  const known = branchesOf(nodes);
  const said = fromUrl() ?? stored().open ?? [];
  // A branch deep in the tree opens the ones above it too.
  const open = new Set();
  for (const id of said.filter((id) => known.has(id))) {
    for (let up = id; up; up = known.get(up)) open.add(up);
  }
  return [...open];
}

/** Listens to the map's tree until the page changes. Returns what undoes it. */
export function keepOpen(box, nodes) {
  const tree = box.querySelector("ui-tree");
  const collapse = box.querySelector(".as-om-collapse");
  const known = branchesOf(nodes);

  const save = (open) => {
    const shown = open.filter((id) => known.has(id) && allOpen(id, open, known));
    // Enough to rebuild the view: the deepest open branch of each line.
    const deepest = shown.filter((id) => !shown.some((other) => other.startsWith(`${id}/`)));
    // Another map on the same page keeps its own branches in the same place.
    const others = (fromUrl() ?? stored().open ?? []).filter((id) => !known.has(id));
    writeUrl([...others, ...deepest]);
    store({ open: [...others, ...deepest] });
    collapse.hidden = open.length === 0;
  };
  const onExpanded = (event) => save(event.detail.value);
  // An agent (or a script) that moves to a node: open the way to it and bring it into view.
  const onValue = (event) => {
    if (event.detail.reason === "item-press" || event.detail.reason === "list-navigation") return;
    if (event.detail.value != null) requestAnimationFrame(() => tree.api.reveal(event.detail.value));
  };
  // Leaving for a page: remember the row and the scroll for the way back.
  const onClick = (event) => {
    const link = event.target.closest?.("a[href]");
    const item = link?.closest("ui-tree-item");
    if (!item || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
    store({ focus: item.getAttribute("value"), scroll: scrollY, back: true });
  };
  const onCollapse = () => {
    tree.api.collapseAll();
    tree.querySelector("ui-tree-item")?.focus();
  };

  tree.addEventListener("expandedchange", onExpanded);
  tree.addEventListener("valuechange", onValue);
  tree.addEventListener("click", onClick);
  collapse.addEventListener("click", onCollapse);
  comeBack(tree);
  return () => {
    tree.removeEventListener("expandedchange", onExpanded);
    tree.removeEventListener("valuechange", onValue);
    tree.removeEventListener("click", onClick);
    collapse.removeEventListener("click", onCollapse);
  };
}

/** Back from a page opened here: the same row, at the same place on the screen. */
function comeBack(tree) {
  const last = stored();
  if (!last.back) return;
  store({ back: false });
  const put = () => {
    scrollTo(0, last.scroll || 0);
    const item = last.focus && tree.querySelector(`ui-tree-item[value="${CSS.escape(last.focus)}"]`);
    if (item && !item.closest("[hidden]")) item.focus({ preventScroll: true });
  };
  // Docsify scrolls to the top after drawing the page, and UI SDK binds the items a frame later.
  requestAnimationFrame(() => requestAnimationFrame(put));
}

/** Each branch's parent: `{ "guides/deploy" → "guides" }`, for the branches only. */
function branchesOf(nodes, parent = null, out = new Map()) {
  for (const n of nodes) {
    if (n.children.length) {
      out.set(n.id, parent);
      branchesOf(n.children, n.id, out);
    }
  }
  return out;
}

function allOpen(id, open, known) {
  for (let up = known.get(id); up; up = known.get(up)) if (!open.includes(up)) return false;
  return true;
}

// ── The URL: Docsify's hash, "#/route?open=a,b" ──

function hashParts() {
  const [route, query = ""] = location.hash.split("?");
  return { route, params: new URLSearchParams(query) };
}

function fromUrl() {
  const value = hashParts().params.get(PARAM);
  return value == null ? null : value.split(",").filter(Boolean);
}

function writeUrl(ids) {
  const { route, params } = hashParts();
  if (ids.length) params.set(PARAM, ids.join(","));
  else params.delete(PARAM);
  // The commas stay readable. The slashes stay encoded: Docsify reads a "/" in the query as part of
  // the route, and the page's relative links would point at the wrong folder.
  const query = params.toString().replace(/%2C/g, ",");
  const hash = query ? `${route}?${query}` : route;
  if (location.hash !== hash) history.replaceState(history.state, "", hash || "#/");
}

// ── The tab: one entry per page ──

const key = () => `outline-map:${hashParts().route}`;

function stored() {
  try {
    return JSON.parse(sessionStorage.getItem(key())) || {};
  } catch {
    return {};
  }
}

function store(patch) {
  try {
    sessionStorage.setItem(key(), JSON.stringify({ ...stored(), ...patch }));
  } catch {
    // Private mode: the URL still carries the open branches.
  }
}
