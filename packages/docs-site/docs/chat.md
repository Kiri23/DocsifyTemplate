# Un chat en tus docs

El botón **Preguntar** de abajo a la derecha es un chat sobre este sitio: lee cualquier página, la cita
con un link y puede abrir cosas de la página que tenés abierta (una rama del
[mapa](/componentes/outline-map.md), por ejemplo). El núcleo es de DocsifyTemplate y lo comparte
cualquier sitio; lo que cambia de un sitio a otro son sus datos, y viven en su carpeta de docs.

## Qué pone cada uno

| Lo pone DocsifyTemplate (`agente/chat.js`) | Lo pone tu sitio (su carpeta de docs) |
|---|---|
| El loop: manda la conversación, corre las herramientas, devuelve sus resultados | Quién es el chat (`Role.named(…).about(…)`) y sus reglas propias (`.rule(…)`) |
| Las herramientas: `pages` y `read` sobre el sitio entero, `snapshot`, `query` y `act` sobre la página | Los pasos de cada modo (`Mode.answer(…)`, `Mode.teach(…)`, `Mode.named(…)`) |
| Las reglas que vienen con cada herramienta: con `read`, leer antes de citar y enlazar con `#/…`; con `act`, solo abrir o mostrar | Lo que sabe de entrada: su catálogo y, si el sitio quiere, el perfil del lector (`Context`) |
| El panel y su estilo (tema `promptbench`) | Las palabras del panel y sus preguntas de ejemplo |

## Ponerlo en tu sitio

1. Un archivo de datos, como [`chat/datos.js`](chat/datos.js) de este sitio: el texto sobre el sitio, los pasos de cada modo, cómo arma el catálogo y las palabras del panel.
2. Un plugin que arma el chat con esos datos, como [`chat/plugin.js`](chat/plugin.js):

   ```js
   const chat = Chat.forSite(siteTools(urlSource(new URL(".", document.baseURI).href)))
     .through("api/chat").model("gemini-4-neon")
     .role(Role.named("mi-sitio").about(ABOUT))
     .mode(Mode.answer(ANSWER_STEPS))          // el primero es el modo con que arranca
     .mode(Mode.teach(TEACH_STEPS))
     .knows(async () => Context.catalog(catalogOf((await site.call("pages")).pages)));

   export const companion = Panel.for(chat).titled("Pregunta a mi-sitio").actingOnPage().toDocsifyPlugin();
   ```

   El módulo exporta solo el panel: `site.js` toma cada export como un plugin.
3. Nombralo en tu `index.html`: `window.$docsify = { pluginModules: ["chat/plugin.js"] }`.
4. Un `/api/chat` en tu servidor que pase el pedido (formato OpenAI) a llm-endpoint con el token de una VM. El de este sitio está en `deploy/Caddyfile`; sin `LLM_ENDPOINT_TOKEN` contesta 503 y el panel dice que el chat está apagado. Ninguna key llega al navegador.

Un sitio privado puede sumar el perfil del lector con `Context.catalog(lines).profile(meMd)`; uno
público no llama a `.profile` y el chat no dice nada de la obra del lector.

## Probarlo

`npm test` corre el núcleo contra un endpoint falso (`test/chat.test.mjs`). Contra un deploy con modelo
de verdad, `test/chat_en_vivo.py` abre el sitio en Chromium y tiene dos conversaciones: una que lee una
página y la cita, y otra que abre una rama del mapa con `act`.
