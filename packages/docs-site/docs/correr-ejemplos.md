# Correr los ejemplos de una página

Un botón **Run** debajo de un bloque de código: corre ese ejemplo en el aparato de quien lee y pone la
salida ahí mismo. Lo usa una persona con el dedo y un agente con `act`, porque es un primitivo de UI
SDK, igual que el botón de copiar.

Ejemplo: en `android-commands`, la página de `termux-battery-status` corre el comando en el teléfono.
Si le preguntas al chat «¿cuánta batería tengo?», usa ese mismo botón y contesta con el número.

## Qué hace falta

Un programita en el aparato de quien lee, que corre los comandos. La página le manda **el id** de un
ejemplo, nunca el texto de un comando; el programita lo busca en su propia copia. Así, una página
alterada no puede correr otra cosa.

```text
página ──► {"id": "a1b2"} ──► programita ──► corre lo que tiene con ese id ──► salida
```

El protocolo está en `plugins/run-client.js`. Un programita que lo habla: `runner/server.mjs` de
`android-commands`. Tiene que escuchar solo dentro del aparato, revisar el origen de la página y pedir
una clave.

## Préndelo en tu sitio

```js
// docs/run.js, nombrado en window.$docsify.pluginModules
import { RunButtons } from "docs-site/plugins/run-button.js";

export const run = RunButtons.through("http://127.0.0.1:4551/correr")
  .when(() => /Android/.test(navigator.userAgent))   // dónde sale el botón
  .wording({ run: "Correr", stop: "Parar" })          // las demás palabras: WORDING en el módulo
  .toDocsifyPlugin();
```

## Marca cada ejemplo

La marca va en el párrafo de arriba del bloque. Sin marca no hay botón:

````md
**Ver la batería** <span data-run="a1b2">solo lee</span>

```bash
termux-battery-status
```

**Ver lo que copiaste** <span data-run="c3d4" data-run-private>solo lee</span>

```bash
termux-clipboard-get
```
````

### Un ejemplo que recibe texto

Con `data-run-input` sale un campo encima del botón. El texto viaja junto al id; el programita lo trata como
dato de ese ejemplo, revisa el largo y nunca lo mete en un comando:

````md
**Dilo con tus palabras** <span data-run="e5f6" data-run-input="Tu pedido" data-run-value="Quiero…" data-run-max="600">solo lee</span>
````

El chat escribe en el mismo campo con `setValue`, y después usa el botón:

```js
await window.agent.act({ steps: [
  { ref: "Tu pedido", action: "setValue", args: ["Quiero aprender inglés"] },
  { ref: "c7", action: "run" }, { ref: "c7", action: "output" },
] });
```

### Una salida en Markdown

Si el programita devuelve Markdown, como la respuesta de un modelo, agregá `data-run-markdown`: la página la
dibuja con títulos, listas, tablas y cambios de código (un bloque `diff`). El HTML que traiga se ve como
texto. Un agente recibe el Markdown tal cual.

````md
**Pregúntale al skill** <span data-run="a7b8" data-run-markdown>solo lee</span>
````

## Lo que ve un agente

| Acción | Qué hace |
|---|---|
| `run` | lo corre; `act` espera hasta 15 segundos |
| `output` | devuelve lo que salió, hasta 8000 letras |
| `stop` | lo para |

`act` no devuelve lo que resuelve una promesa, por eso correr y leer son dos pasos de una misma llamada:

```js
await window.agent.act({ steps: [{ ref: "c7", action: "run" }, { ref: "c7", action: "output" }] });
```

Leer es lo que saca la salida del aparato, porque se le manda al modelo. Con `data-run-private`, `output`
abre una pregunta con la salida a la vista y espera un sí. Un clic hecho por código no cuenta, y cada
lectura pregunta otra vez. La salida tampoco está en el DOM: vive en un shadow root cerrado.

Eso cuida la salida de los agentes que usan la página. No protege de un script malo dentro del sitio.
