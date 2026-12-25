# DocsifyTemplate

Sitios de documentación interactivos sin paso de build:
- **`packages/docs-site/`**: Docsify 5 + tema `prompt-bench` + Preact/signals por import map + componentes que leen el propio Markdown marcado con `<!-- as: nombre -->`. Fuente única de verdad del sitio publicado en <https://doctemplate.kiri231.com/>.
- **`packages/docs-export/`**: Exportación de páginas Markdown a Typst (`.typ`) y PDF (`.pdf`), separada en `motor/` (sin Node ni browser), `transportes/node/` (`npm run docs:exportar`), `transportes/browser/` (pandoc.wasm y typst.ts, con URLs que pone el sitio) y `transportes/docsify/` (plugin opcional `exportButton` para Docsify 5).
- **`packages/chat/`**: `@docsify-template/chat`, widget de chat IA en el navegador con inferencia WebGPU (`@huggingface/transformers`), Web Worker dedicado y adaptador para Docsify. Independiente de `docs-site`.

## Comandos

```bash
npm ci --ignore-scripts
npm test
npm run check:docs -- packages/docs-site/docs --components packages/docs-site/docs/propios/retro-semanal.js
npm run serve                                        # → http://localhost:3010/packages/docs-site/docs/
npm run docs:serve -- <carpeta> [--home README.md]   # → http://localhost:3011/
npm run docs:armar -- <carpeta-docs> [--check]
npm run docs:exportar -- <archivo.md> [--out <ruta.typ|ruta.pdf>]
npm run docs:pr -- packages/docs-site/docs/prs/<n>.html [--check]   # summarize-pr → prs/<n>.md
npm run docs:mcp -- <carpeta|url> [--home README.md] [--header "Nombre: valor"]   # MCP de solo lectura: pages + read, sin navegador
python3 packages/docs-site/test/pr_agente.py         # resúmenes de PR en Chromium, como los ve un agente
python3 packages/docs-site/test/stepper_agente.py    # el stepper (primitivo propio de UI SDK) como persona y como agente
python3 packages/docs-site/test/outline_map_agente.py  # el mapa (outline-map, ui-tree de UI SDK) como persona y como agente
python3 packages/docs-site/test/run_button_agente.py  # el botón de correr como persona y como agente
python3 packages/docs-site/test/chat_en_vivo.py --url <deploy> [--header "Nombre: valor"]  # el chat con modelo real: lee y cita, y act
python3 ~/Code/MyClaudeSkills/bin/kiri-glosario GLOSSARY.md   # vocabulary.ttl de GLOSSARY.md
npm run docs:armar -- packages/docs-site/docs --root .      # copia GLOSSARY.md al sitio (_catalogo/)
```

## Estructura

```text
DocsifyTemplate/
├── packages/
│   ├── docs-site/
│   │   ├── site.js          # Entrada en una línea (import map, tema, plugins, componentes)
│   │   ├── as/              # Parser de marcas <!-- as: ... -->, shapes, helpers Typst y montaje Preact
│   │   ├── components/      # Componentes integrados (annotated-block, option-picker, outline-map, stepper, terminal) y pr/ (resúmenes de summarize-pr, con UI SDK)
│   │   ├── plugins/         # file-links.js, glossary-terms.js, ui-sdk.js (elementos ui-* y agente), run-button.js + run-client.js (correr un ejemplo en el aparato de quien lee; guía en docs/correr-ejemplos.md), page-text.js (tool read), pr-terms.js
│   │   ├── pr/              # Conversor summarize-pr → Markdown (motor puro) y su validador; summarize-pr/ = copia de upstream @72199a8 (NOTICE)
│   │   ├── agente/          # pagina_mcp.py: una página en Chromium como servidor MCP; sitio.js + fuentes/: pages y read de un sitio entero, sin navegador (bin/mcp.mjs); chat.js + chat/: núcleo del chat de los docs (builder, loop, reglas por herramienta, panel)
│   │   ├── theme/           # Tema prompt-bench (tokens.css, plugins, store)
│   │   ├── bin/             # CLIs: serve.mjs, check.mjs, armar.mjs, pr.mjs, mcp.mjs (+ lib/)
│   │   ├── docs/            # Docs y showcase del paquete (incl. propios/retro-semanal.js, chat/ = datos y plugin del chat de este sitio, prs/<n>.html de summarize-pr y su prs/<n>.md)
│   │   └── test/            # Suite Node (`node --test`) + recorrido opcional en Chromium
│   ├── docs-export/
│   │   ├── motor/           # Núcleo agnóstico (Export, expansión de componentes, mermaid, Pandoc)
│   │   ├── templates/       # Plantilla Typst branded.typ
│   │   ├── filters/         # Filtro Lua mermaid-placeholder.lua
│   │   ├── transportes/     # node/ (engines.js, bin/exportar.mjs), browser/ (wasm), docsify/ (exportButton)
│   │   └── test/            # Suite Node (`node --test`)
│   └── chat/
│       ├── index.js
│       ├── core/            # chat-engine.js, worker.js (WebGPU)
│       ├── ui/              # chat-dom.js
│       └── adapters/        # docsify.js
├── deploy/
│   ├── Dockerfile           # Caddy estático sirviendo packages/docs-site/docs + runtime
│   ├── Dockerfile.dockerignore
│   ├── Caddyfile
│   ├── compose.prod.yaml
│   └── smoke-image.mjs      # Prueba de humo de la imagen (allowlist exacto, headers, 404)
└── .github/workflows/
    ├── deploy.yml           # PR: tests + build + smoke; main: publish GHCR + deploy VPS
    ├── fichas.yml           # Valida proyecto.ttl
    └── kiri-pm.yml          # Sincroniza issues/PRs al Project #9
```

## Reglas clave

- **El glosario es `GLOSSARY.md`** (formato de Pocock: `**Término**:` + definición + `_Avoid_:`). De él salen `vocabulary.ttl` (`kiri-glosario`) y su página en el sitio (`incluir.txt` → `_catalogo/`). Al cambiarlo, regenerá los dos: CI corre el `--check` del catálogo y un test compara los términos con el `.ttl`.

- **Sin colores fuera de `tokens.css`:** Todo valor de color (`#hex`, `rgb(...)`, colores nombrados) en `packages/docs-site/` vive únicamente en `packages/docs-site/theme/tokens.css`. Lo hace cumplir `packages/docs-site/test/theme.test.mjs`.
- **Sin build:** El navegador carga `packages/docs-site/` tal cual vía ESM e import map en `site.js`.
- **El Markdown es el dato:** Los componentes en `packages/docs-site/components/` son objetos `{ name, takes, attrs, read, view }` donde `read` transforma nodos DOM del Markdown en props (o lanza `ShapeError`) y `view` es una función Preact pura. `bin/check.mjs` ejecuta el mismo `read` en Node con `marked` + `linkedom`.
- **UI SDK, una sola copia de `@ui-sdk/core`:** todo `@ui-sdk/*` entra por el import map de `site.js`, misma versión y `?deps=@ui-sdk/core@<versión>`. Con dos copias el snapshot del agente sale vacío (`test/ui-sdk.test.mjs`, `test/pr_agente.py`). Un componente que UI SDK no trae se hace con `definePrimitive` en `plugins/` (ejemplo: `plugins/stepper.js`), importando los archivos de `@ui-sdk/core` y `define-element` del mismo import map.
- **El chat: núcleo acá, datos en cada sitio.** `agente/chat.js` (Chat, Role, Mode, Context) y `agente/chat/` no saben de ningún sitio; quién es el chat, los pasos de cada modo y su catálogo viven en la carpeta de docs del sitio (acá, `docs/chat/`). Si un sitio necesita tocar el núcleo, se generaliza el núcleo. Una regla que viene de una herramienta va en `TOOL_RULES` (`agente/chat/prompt.js`), no en los datos de un sitio. El navegador habla con `/api/chat` del mismo sitio; el token de llm-endpoint queda en el servidor (`deploy/Caddyfile`).
- **Deploy automático en `main`:** `.github/workflows/deploy.yml` publica y despliega a `https://doctemplate.kiri231.com/` en cada push a `main` que toque `packages/docs-site/**`, `package*.json`, `deploy/*` o `deploy.yml`. No trabajar directo sobre `main`.
