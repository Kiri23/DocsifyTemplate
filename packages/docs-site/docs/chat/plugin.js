// El chat de estos docs: el núcleo de DocsifyTemplate (agente/chat.js) con los datos de este sitio
// (chat/datos.js). index.html lo nombra en window.$docsify.pluginModules; site.js toma cada export de
// este módulo como un plugin, así que exporta solo el panel.
//
// Cada pregunta va a /api/chat del mismo sitio: el servidor (deploy/Caddyfile) la pasa a llm-endpoint
// con el token de la VM, que nunca llega al navegador. Sin token, /api/chat contesta 503 y el panel
// dice que el chat está apagado.
import { Chat, Context, Mode, Role } from "docs-site/agente/chat.js";
import { Panel } from "docs-site/agente/chat/panel.js";
import { siteTools } from "docs-site/agente/sitio.js";
import { urlSource } from "docs-site/agente/fuentes/url.js";
import { ABOUT, ANSWER_STEPS, LANGUAGE_RULE, PANEL, TEACH_STEPS, catalogOf } from "./datos.js";

// Las páginas de este sitio, pedidas al mismo servidor que sirve index.html.
const site = siteTools(urlSource(new URL(".", document.baseURI).href));

const chat = Chat.forSite(site)
  .through("api/chat").model("gemini-4-neon")
  .role(Role.named("docs-site").about(ABOUT).rule(LANGUAGE_RULE))
  .mode(Mode.answer(ANSWER_STEPS).label("Responder"))
  .mode(Mode.teach(TEACH_STEPS).label("Enseñar"))
  .knows(async () => Context.catalog(catalogOf((await site.call("pages")).pages)));

export const companion = Panel.for(chat)
  .titled(PANEL.title)
  .suggesting(PANEL.suggestions)
  .wording(PANEL.wording)
  .actingOnPage()
  .toDocsifyPlugin();
