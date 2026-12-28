// Talks to a runner: a small program on the reader's own device that runs the examples of a site.
// The page sends the id of an example, never the text of a command; the runner looks it up in its own
// copy of the site. The protocol, which any runner can speak:
//
//   POST <url>   Authorization: Bearer <key>   {"id": "…"}   or {"id": "…", "input": "…"}
//   200 → one JSON per line: {"texto": "…"} as it comes out, then {"fin": {"codigo": 0, "cortado": null}}
//         `cortado` says why the runner stopped it: "tiempo" (too long) or "largo" (too much output)
//   401 → the key is wrong          anything else → {"error": "<reason>"}
//
// `input` is what the reader wrote in the example's field, only for an example that has one. It is data for
// that example: the runner checks its length and never makes it part of a command.
//
// No DOM here: it runs in Node too (test/run-button.test.mjs).

/** Why a run gave no result. `reason` is "unreachable", "key", "stopped" or what the runner answered. */
export class RunError extends Error {
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}

/** Color and cursor codes that a terminal reads and a page shows as noise. */
const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;

async function* linesOf(body) {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let rest = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const lines = (rest + value).split("\n");
    rest = lines.pop();
    yield* lines;
  }
  if (rest) yield rest;
}

/**
 * Runs one example and resolves when it ends.
 * @param {string} url the runner
 * @param {{ id: string, input?: string, key: string, signal?: AbortSignal, onText(text: string): void }} example
 * @returns {Promise<{ exit: number | null, cut: "tiempo" | "largo" | null }>}
 * @throws {RunError}
 */
export async function runExample(url, { id, input, key, signal, onText }) {
  const failed = (error) => (error instanceof RunError ? error : new RunError(signal?.aborted ? "stopped" : "unreachable"));
  try {
    const response = await fetch(url, {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({ id, input }),
    });
    if (response.status === 401) throw new RunError("key");
    if (!response.ok) throw new RunError((await response.json().catch(() => ({}))).error ?? `HTTP ${response.status}`);
    for await (const line of linesOf(response.body)) {
      if (!line.trim()) continue;
      const { texto, fin } = JSON.parse(line);
      if (texto) onText(texto.replace(ANSI, ""));
      if (fin) return { exit: fin.codigo, cut: fin.cortado };
    }
    // The runner went away before saying how it ended.
    throw new RunError("unreachable");
  } catch (error) {
    throw failed(error);
  }
}
