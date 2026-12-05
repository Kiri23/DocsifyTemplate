// A map of a hierarchy the reader explores before reading: it starts with the first level, a branch
// opens to show what is inside, and a page opens from its row. The Markdown is a nested list:
//
//   <!-- as: outline-map label="Mapa de la guía" -->
//   - Guides: What to read before the first page.
//     - [Getting started](guides/start.md): One sentence about it.
//     - [Deploy](guides/deploy.md "beta"): One sentence about it.
//   - Reference
//     - [Feature](playbooks/feature.md): A page that is also a branch.
//       - ↗ [Config](reference/config.md)
//
// An item with a link is a page; the text after ":" is its one-line description, and the link's
// title, split by commas, are its tags. An item without a link is a branch, and the text after ":"
// shows under it when it opens. An item that starts with ↗ points at a page that lives elsewhere in
// the map (drawn dashed). Instead of the list, the marker may name a JSON file with the same nodes:
// `<!-- as: outline-map src="mapa.json" -->`, `[{ label, href?, desc?, tags?, ref?, children? }]`.
//
// The tree is UI SDK's (`ui-tree`, plugins/ui-sdk.js): its keys, its one tab stop, and the agent's
// snapshot and act (expand, collapse, setValue to move to a node). This file reads the Markdown,
// draws the elements and keeps the open branches in the URL and in the tab (outline-map-state.js).
import { useEffect, useRef } from "preact/hooks";
import { html } from "htm/preact";
import { sequence, ShapeError } from "../as/shapes.js";
import { openAtStart, keepOpen } from "./outline-map-state.js";

export const outlineMap = {
  name: "outline-map",
  takes: sequence("ul").orJson("src"),
  attrs: ["label"],
  read({ nodes: [list], attrs, data }) {
    const nodes = data !== undefined ? fromJson(data) : fromList(list);
    if (!nodes.length) throw new ShapeError("el mapa no tiene ningún punto");
    return { label: attrs.label ?? "Mapa", nodes, pages: countPages(nodes) };
  },
  view: OutlineMap,
};

// ── Reading: the list or the JSON, to the same nodes ──

/** The nodes of a nested list, as the Markdown left it (already HTML). */
function fromList(ul, parent = "") {
  const nodes = [];
  for (const li of [...ul.children].filter((el) => el.localName === "li")) {
    const sub = [...li.children].find((el) => el.localName === "ul" || el.localName === "ol");
    // A list with blank lines between its items wraps each one in a <p>.
    const own = [...li.childNodes].filter((n) => n !== sub);
    const inline = own.length === 1 && own[0].localName === "p" ? [...own[0].childNodes] : own.flatMap((n) => (n.localName === "p" ? [...n.childNodes] : [n]));
    const node = itemOf(inline, parent);
    if (sub) node.children = fromList(sub, node.id);
    nodes.push(checked(node));
  }
  return unique(nodes, parent);
}

/** One item's own text: a link or a name, and what follows its first ":". */
function itemOf(inline, parent) {
  let text = inline.map((n) => n.textContent).join("").trim();
  const ref = text.startsWith("↗");
  const link = inline.find((n) => n.localName === "a");
  let label, href, tags;
  if (link) {
    label = link.textContent.trim();
    href = link.getAttribute("href");
    tags = splitTags(link.getAttribute("title"));
    const after = inline.slice(inline.indexOf(link) + 1).map((n) => n.textContent).join("");
    text = after.trim().replace(/^[:—–-]\s*/, "");
  } else {
    text = text.replace(/^↗\s*/, "");
    const colon = text.indexOf(":");
    label = (colon === -1 ? text : text.slice(0, colon)).trim();
    text = colon === -1 ? "" : text.slice(colon + 1).trim();
    tags = [];
  }
  if (!label) throw new ShapeError(`un punto del mapa no tiene nombre (${parent || "primer nivel"})`);
  return node({ label, href, desc: text, tags, ref, parent });
}

/** The nodes of a JSON file: `[{ label, href?, desc?, tags?, ref?, children? }]`. */
function fromJson(data, parent = "") {
  if (!Array.isArray(data)) throw new ShapeError("el JSON del mapa tiene que ser una lista de puntos");
  const nodes = data.map((item) => {
    if (!item || typeof item.label !== "string" || !item.label.trim()) {
      throw new ShapeError(`cada punto del JSON necesita "label" (${parent || "primer nivel"})`);
    }
    const tags = Array.isArray(item.tags) ? item.tags.map(String) : splitTags(item.tags);
    const made = node({ label: item.label.trim(), href: item.href, desc: item.desc ?? "", tags, ref: !!item.ref, parent });
    if (item.children !== undefined) made.children = fromJson(item.children, made.id);
    return checked(made);
  });
  return unique(nodes, parent);
}

function node({ label, href, desc, tags, ref, parent }) {
  const id = `${parent ? `${parent}/` : ""}${ref ? "ref-" : ""}${slug(label)}`;
  return { id, label, href: href || null, desc: desc || "", tags, ref, children: [] };
}

/** A reference points at a page and opens nothing. */
function checked(node) {
  if (node.ref && !node.href) throw new ShapeError(`la referencia "${node.label}" necesita un link`);
  if (node.ref && node.children.length) throw new ShapeError(`la referencia "${node.label}" no puede tener hijos`);
  return node;
}

/** Two siblings with the same name would share an address in the URL. */
function unique(nodes, parent) {
  const seen = new Set();
  for (const n of nodes) {
    if (seen.has(n.id)) throw new ShapeError(`"${n.label}" sale dos veces en ${parent || "el primer nivel"}`);
    seen.add(n.id);
  }
  return nodes;
}

function splitTags(title) {
  return (title ?? "").split(",").map((t) => t.trim()).filter(Boolean);
}

/** A name as it goes in the URL: "Getting started" → "getting-started". */
function slug(text) {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "x";
}

function countPages(nodes) {
  return nodes.reduce((sum, n) => sum + (n.href && !n.ref ? 1 : 0) + countPages(n.children), 0);
}

// ── Drawing ──

const ARROW = html`<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14" /><path d="m12 5 7 7-7 7" /></svg>`;

let maps = 0;

function OutlineMap({ label, nodes, pages }) {
  const box = useRef(null);
  const ids = useRef(null);
  ids.current ??= `as-om-${++maps}`;
  const open = openAtStart(nodes);

  useEffect(() => keepOpen(box.current, nodes), []);

  const keys = `${ids.current}-keys`;
  return html`
    <div class="as-om" ref=${box}>
      <ul class="as-om-legend" aria-label="Cómo se lee el mapa">
        <li><span class="as-om-handle" aria-hidden="true"></span>Abre una rama</li>
        <li><span class="as-om-go">${ARROW}</span>Abre la página</li>
        <li><span class="as-om-dash" aria-hidden="true"></span>Una página de otra rama</li>
      </ul>
      <p class="as-om-keys" id=${keys}>Con el teclado: las flechas mueven, → abre una rama, ← la cierra, Enter abre la página.</p>
      <div class="as-om-root">
        <span class="as-om-origin" aria-hidden="true"></span>
        <span class="as-om-root-name">${label}</span>
        <span class="as-om-count">${pages} ${pages === 1 ? "página" : "páginas"}</span>
        <button type="button" class="as-om-collapse" hidden=${!open.length}>Cerrar todo</button>
      </div>
      <ui-tree class="as-om-tree" aria-label=${label} aria-describedby=${keys}
        default-expanded=${open.join(",")} keep-mounted>
        ${nodes.map((n) => html`<${Node} key=${n.id} node=${n} open=${open} prefix=${ids.current} />`)}
      </ui-tree>
    </div>
  `;
}

function Node({ node, open, prefix }) {
  const branch = node.children.length > 0;
  const isOpen = branch && open.includes(node.id);
  const desc = node.desc && `${prefix}-${node.id}-d`;
  const name = node.href
    ? html`<ui-tree-item-label as-child><a class="as-om-name" href=${node.href}>${node.label}</a></ui-tree-item-label>`
    : html`<ui-tree-item-label class="as-om-name">${node.label}</ui-tree-item-label>`;
  return html`
    <ui-tree-item value=${node.id} class="as-om-node" aria-describedby=${desc || undefined}
      data-page=${node.href ? "" : undefined} data-ref=${node.ref ? "" : undefined}
      aria-expanded=${branch ? String(isOpen) : undefined}>
      <div class="as-om-row">
        ${branch
          ? html`<ui-tree-item-indicator class="as-om-handle"></ui-tree-item-indicator>`
          : html`<span class="as-om-dot" aria-hidden="true"></span>`}
        <span class="as-om-item">
          ${name}
          ${node.href && html`<span class="as-om-desc" id=${desc || undefined} aria-hidden="true">${node.desc}</span>`}
          ${node.tags.length > 0 && html`<span class="as-om-tags" aria-hidden="true">${node.tags.map((t) => html`<span class="as-om-tag">${t}</span>`)}</span>`}
          ${node.href && html`<span class="as-om-go" aria-hidden="true">${ARROW}</span>`}
        </span>
      </div>
      ${branch && html`
        <ui-tree-group class="as-om-kids" hidden=${!isOpen}>
          ${!node.href && node.desc && html`<div class="as-om-purpose" id=${desc} aria-hidden="true">${node.desc}</div>`}
          ${node.children.map((c) => html`<${Node} key=${c.id} node=${c} open=${open} prefix=${prefix} />`)}
        </ui-tree-group>
      `}
    </ui-tree-item>
  `;
}
