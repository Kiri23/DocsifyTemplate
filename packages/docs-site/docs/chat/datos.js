// Lo que el chat de estos docs sabe de sí mismo: quién es, los pasos de cada modo, cómo arma su
// catálogo y lo que muestra el panel. Solo datos: el chat (agente/chat.js) y su panel
// (agente/chat/panel.js) son de DocsifyTemplate y los comparte cualquier sitio.
//
// Lo usa chat/plugin.js, que arma el chat con esto; test/chat.test.mjs arma el mismo chat en Node.

/** Quién es el chat, para el modelo. */
export const ABOUT = `docs-site = the docs of DocsifyTemplate (Kiri23): docs sites with no build step on Docsify 5. Components read the page's own Markdown marked with <!-- as: name -->; UI SDK lets an agent read and act on the page; docs-mcp serves a site to an agent.
READER: someone who wants to use DocsifyTemplate for their own repo's docs, or to understand a component.`;

/** Una regla propia de este sitio: los docs están en español. */
export const LANGUAGE_RULE = "Answer in Spanish, the language of this site, unless the reader writes in another language.";

export const ANSWER_STEPS = `Quick lookup.
STEPS:
1. LEAD with the answer in one sentence: the ONE page, component or command to reach for.
2. WHY it fits, 1-2 bullets, each with a short QUOTE from its page.
3. ALTERNATIVES: max 2, one line each, with LINKS.
4. NEXT: the exact Markdown, command or config line to try, in a code block, when there is one.
FORMAT: ≤150 words. No preamble, no closing offer.`;

export const TEACH_STEPS = `A short lesson.
STEPS:
1. START with ONE CONCRETE EXAMPLE from this site: a page, a component as it is used, a command.
2. BUILD UP one idea per step; each step rests on the previous one. DEFINE each term at first use (the glossary page has them).
3. CONNECT as edges: A → B, because … (a component reads Markdown, a plugin registers a tool), each with a LINK.
4. CHECK: END with ONE question the reader can answer to test their understanding.
FORMAT: plain words, ≤250 words, short paragraphs or a numbered list.`;

/**
 * El catálogo: una línea por página del sidebar, con su título y su grupo.
 * @param {{ page: string, title: string, group?: string }[]} pages lo que devuelve la herramienta pages
 */
export function catalogOf(pages) {
  return pages.map((p) => `${p.page} — ${p.title}${p.group ? ` · ${p.group}` : ""}`);
}

export const PANEL = {
  title: "Pregunta a docs-site",
  suggestions: [
    "¿Cómo pongo estos docs en mi repo?",
    "¿Qué hace el componente stepper y cómo lo uso?",
    "¿Qué componente me sirve para una guía de varios pasos?",
  ],
  wording: {
    launcher: "Preguntar",
    send: "Enviar",
    busy: "Pensando…",
    placeholder: "Preguntá sobre estos docs…",
    reset: "Nueva",
    resetTitle: "Empezar otra conversación",
    close: "Cerrar",
    on: "En",
    empty: "Preguntá cómo se conectan las páginas, o cuál te sirve para lo que estás haciendo. Las respuestas enlazan las páginas de donde salen.",
  },
};
