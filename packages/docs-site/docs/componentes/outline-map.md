# outline-map

Un mapa para recorrer una jerarquía antes de leerla: arranca con el primer nivel, una rama se abre
para mostrar lo que tiene adentro y una página se abre desde su fila. El cuadrado con `+` abre una
rama; una fila con flecha abre una página. Las ramas abiertas quedan en la URL (`?open=…`) y en la
pestaña: al recargar, al volver de una página o con un link compartido, el mapa sale como quedó.

Ejemplo: este mismo sitio.

<!-- as: outline-map label="docs-site" -->
- Tutoriales: Cómo un agente usa los componentes de una página, de a un paso.
  - [Getting Started](../ui-sdk/01-getting-started.md): El primer componente que un agente ve y mueve.
  - [Varios componentes y query](../ui-sdk/02-varios-y-query.md): Buscar un componente entre varios.
  - [Permisos con allow](../ui-sdk/03-permisos-allow.md): Qué puede hacer el agente sin preguntar.
  - [Primitivo propio](../ui-sdk/04-primitivo-propio.md "definePrimitive"): Un componente que UI SDK no trae.
  - [WebMCP y read](../ui-sdk/05-webmcp.md): Las herramientas que el navegador le da a su agente.
  - [Agente afuera](../ui-sdk/06-agente-externo-mcp.md "MCP"): Claude Code mueve la página por MCP.
- Guías prácticas: Una tarea cada una.
  - [Servir los docs de otro repo](../servir-otro-repo.md): Un repo con Markdown, sin copiar nada.
  - [El catálogo](../catalogo.md): Mostrar archivos del repo en el sitio.
  - [Traer tu propia UI](../traer-tu-ui.md): Componentes de un repo, junto a los de fábrica.
  - [Resúmenes de PR](../resumenes-de-pr.md): Lo que deja summarize-pr, como página.
    - ↗ [El glosario](../_catalogo/GLOSSARY.md)
- Referencia: Lo que una página puede nombrar con una marca.
  - Componentes
    - [annotated-block](annotated-block.md): Un bloque de código con notas numeradas.
    - [option-picker](option-picker.md): Elegir un valor y ver qué pasa.
    - [outline-map](outline-map.md): Este mapa.
    - [stepper](stepper.md "UI SDK"): Los pasos de una guía de a uno.
    - [terminal](terminal.md): Una sesión de terminal que se escribe sola.
  - [Glosario del repo](../_catalogo/GLOSSARY.md): Las palabras del repo y lo que quieren decir.

## Cómo se escribe

La marca va justo antes de una lista anidada. Cada punto es un nombre, y lo que sigue a sus `:`
lo describe:

```md
<!-- as: outline-map label="Mapa de la guía" -->
- Guías: Lo que hay que leer antes de la primera página.
  - [Primeros pasos](guias/empezar.md): Una frase sobre ella.
  - [Publicar](guias/publicar.md "beta"): Una frase sobre ella.
- Referencia
  - [Una página que también es rama](referencia/feature.md): Se abre con el cuadrado.
    - ↗ [Config](referencia/config.md)
```

- **Un punto con link es una página.** Lo que sigue a `:` es su descripción, en la misma fila. El
  título del link (`"beta"`, varios separados por comas) son sus etiquetas.
- **Un punto sin link es una rama.** Lo que sigue a `:` sale debajo de ella cuando se abre.
- **Un punto con una lista adentro se abre.** Si además tiene link, la fila lleva dos blancos: el
  cuadrado abre la rama y el nombre abre la página.
- **Un punto que empieza con `↗` apunta a una página de otra rama.** Se dibuja punteado y no se abre.
- `label` nombra el mapa: es la raíz que se ve arriba y el nombre con que un agente lo encuentra.
- Cada punto tiene una dirección hecha de los nombres del camino (`guias/primeros-pasos`). Es la que
  va en la URL y la que usa un agente. Dos hermanos con el mismo nombre no se aceptan.
- En un link escrito a mano que abre ramas, la barra va como `%2F`:
  `outline-map.md?open=referencia%2Fcomponentes`. Docsify lee una `/` de la consulta como parte de
  la ruta, y los links relativos de la página apuntarían a otra carpeta. La URL que el mapa escribe
  ya va así.

## Desde un JSON

Para un sitio que genera su jerarquía, la marca nombra un archivo, relativo a la página, en lugar
de la lista: `<!-- as: outline-map label="Ejemplo JSON" src="outline-map.json" -->`. Cada punto es
`{ label, href?, desc?, tags?, ref?, children? }`, lo mismo que dice la lista.

<!-- as: outline-map label="Ejemplo JSON" src="outline-map.json" -->

## Con el teclado

Una sola parada de Tab: la fila donde quedó el foco. Las flechas arriba y abajo mueven, `→` abre una
rama (y si ya está abierta, baja a su primer hijo), `←` la cierra (o sube al padre), `Home` y `End`
van al primero y al último, una letra salta al próximo nombre que empieza con ella, `*` abre las
hermanas y `Enter` abre la página. Volver con el botón Atrás deja el foco en la fila de la que salió
y la página en el mismo lugar.

## Un agente

El árbol es el de [UI SDK](https://ui-sdk.dev) (`ui-tree`), así que el agente de la página
([plugins/ui-sdk.js](../ui-sdk/01-getting-started.md)) lo ve sin una herramienta escrita para él:
`snapshot` lista el mapa con sus ramas abiertas (`expanded`) y cada punto con su dirección, y `act`
lo mueve.

```js
await window.agent.act({ steps: [{ ref: "docs-site", action: "expand", args: ["referencia"] }] });
// Ir a un punto: abre el camino hasta él y lo trae a la vista.
await window.agent.act({ steps: [{ ref: "docs-site", action: "setValue", args: ["referencia/componentes/stepper"] }] });
```

`test/outline_map_agente.py` usa este mapa como persona y como agente.
