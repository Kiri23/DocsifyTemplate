import { RunButtons } from "docs-site/plugins/run-button.js";

export const run = RunButtons.through("http://127.0.0.1:4551/correr").toDocsifyPlugin();
