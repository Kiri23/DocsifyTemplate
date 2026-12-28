// "Run" on a code block, as a UI SDK primitive: a person taps it and the output shows under the
// command; an agent sees it in snapshot ("run-button") and uses the same button through act:
//
//   act({ steps: [{ ref: "c7", action: "run" }, { ref: "c7", action: "output" }] })
//
// UI SDK's act doesn't hand back what a promise resolves to, but it waits (up to 15 s) while the
// component says `pending`. So `run` starts, and `output` reads what came out so far.
//
// Reading is the step that takes the output out of the device: it goes to the agent's model. For an
// example marked private, `output` waits for the reader's yes (allowOutput, which plugins/ui-sdk.js
// adds to the agent's `allow`), with the output in front of them. The output lives in a closed shadow
// root, so an agent can't get it from the DOM instead.
//
// What runs the example is a program on the reader's device (run-client.js has the protocol).
// A site turns it on in a module of window.$docsify.pluginModules:
//
//   export const run = RunButtons.through("http://127.0.0.1:4551/correr")
//     .when(() => /Android/.test(navigator.userAgent))
//     .wording({ run: "Correr", stop: "Parar" })
//     .toDocsifyPlugin();
//
// and marks each example with an element before its code block: data-run="<id>", plus
// data-run-private when an agent has to ask before it reads the output.
//
// An example that takes text gets a field above its button, UI SDK's ui-textarea, so an agent writes in it
// with act's setValue: data-run-input="<label>", and optionally data-run-value="<first text>" and
// data-run-max="<characters>" (600). An output that is Markdown, like a model's answer, is drawn as such with
// data-run-markdown; agents still get its text. The text goes to the runner next to the id, never as a command.
import { definePrimitive } from "@ui-sdk/core/primitive";
import { createChange } from "@ui-sdk/core/input-source";
import { createParts, wrappedButton } from "@ui-sdk/web/define-element";
import "@ui-sdk/web/textarea";
import { renderMarkdown } from "../agente/chat/markdown.js";
import { runExample } from "./run-client.js";

/** The most text a field takes when its example does not say. */
const INPUT_CHARS = 600;
/** The most output an agent gets; the reader sees all of it. */
const AGENT_CHARS = 8000;

// Every word the button shows, in English; a site passes its own in wording().
const WORDING = {
  run: "Run",
  stop: "Stop",
  running: "Running…",
  label: "Run",
  output: "Output",
  key: "Paste the key",
  save: "Save",
  needsKey: "The first time it needs the key of the runner on this device.",
  wrongKey: "That is not the key. Paste it again.",
  stopped: "Stopped.",
  unreachable: "No answer from the runner on this device.",
  tooLong: "It was still running, so it was stopped.",
  tooMuch: "Too much output: this is the start.",
  empty: "Done, with no output.",
  exit: "Exit code",
  needsInput: "Write something first.",
  longInput: "That text is too long. The most characters it takes:",
  ask: "An agent wants to read this output. It would be sent to its model.",
  allow: "Let it read",
  deny: "No",
};

export const runButtonPrimitive = definePrimitive({
  name: "run-button",
  state: () => ({ status: "idle", pending: false, error: null }),
  api: (context) => {
    const change = createChange(context);
    let example;
    let current = null;
    let result = null;
    let mayRead = false;

    const set = (values, event) => {
      for (const [key, value] of Object.entries(values)) change(key, value, { reason: event ? "press" : "agent", event });
    };

    async function start(event) {
      const mine = new AbortController();
      current = mine;
      result = null;
      mayRead = false;
      set({ status: "running", error: null, pending: true }, event);
      try {
        result = await example.start(mine.signal);
        if (current === mine) set({ status: "done", pending: false }, event);
      } catch (error) {
        if (current === mine) set({ status: "failed", error: error.message, pending: false }, event);
      } finally {
        if (current === mine) current = null;
      }
    }

    const stop = () => { current?.abort(); };
    return {
      run(event) {
        if (!current) start(event);
      },
      stop,
      /** What came out so far, for an agent. */
      output() {
        if (example.isPrivate && !mayRead) throw new Error("The reader did not let an agent read this output.");
        mayRead = false;
        const text = example.text();
        if (!result && !current && !text) throw new Error("Nothing has run yet: run it first.");
        return {
          running: Boolean(current),
          exit: result?.exit ?? null,
          text: text.slice(0, AGENT_CHARS),
          ...(text.length > AGENT_CHARS && { cut: `first ${AGENT_CHARS} of ${text.length} characters` }),
        };
      },
      internal: {
        attach(given) { example = given; },
        letRead() { mayRead = true; },
      },
    };
  },
  slots: (slot) => ({
    root: slot({
      role: "button",
      focus: "native",
      press: ({ api, store }, event) => (store.get().status === "running" ? api.stop() : api.run(event)),
      attrs: (state) => ({ type: "button", "data-status": state.status }),
      bind: (el, part) => {
        const { example, wording } = el.closest("as-run-button");
        part.api.internal.attach(example);
        example.letRead = part.api.internal.letRead;
        const show = () => { el.textContent = part.store.get().status === "running" ? wording.stop : wording.run; };
        show();
        const unsubscribe = part.store.subscribe(show);
        return () => {
          unsubscribe();
          part.api.stop();
        };
      },
    }),
  }),
  agent: { actions: ["run", "stop", "output"] },
});

/** Registers `<as-run-button>`; plugins/ui-sdk.js calls it before it makes the agent. */
export function defineRunButton() {
  if (customElements.get("as-run-button")) return;
  createParts(runButtonPrimitive, {
    root: { tag: "as-run-button", target: wrappedButton, display: "contents" },
  });
}

/**
 * The agent's `allow` for this component: everything passes except reading a private output, which
 * waits for the reader. No answer, or a page change, is a no.
 * @param {{ component: string, label?: string, action: string }} step
 * @param {{ signal?: AbortSignal }} [options]
 * @returns {Promise<boolean>}
 */
export async function allowOutput(step, { signal } = {}) {
  if (step.component !== "run-button" || step.action !== "output") return true;
  const hosts = [...document.querySelectorAll("as-run-button")].filter((host) => host.example.label === step.label);
  // Two examples with one name: ask about a private one, and only that one becomes readable.
  const host = hosts.find((h) => h.example.isPrivate) ?? hosts[0];
  if (!host?.example.isPrivate) return true;
  const yes = await askReader(host, signal);
  if (yes) host.example.letRead();
  return yes;
}

const make = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

// A modal dialog and not a line under the command: on a phone the chat's panel covers the page.
function askReader({ example, wording }, signal) {
  return new Promise((resolve) => {
    const answer = (yes) => {
      signal?.removeEventListener("abort", deny);
      removeEventListener("hashchange", deny);
      dialog.remove();
      resolve(yes);
    };
    const deny = () => answer(false);
    const peek = outputBox(wording);
    peek.add(example.text());
    const dialog = make("dialog", { className: "run-ask" },
      make("p", { textContent: wording.ask }),
      make("code", { textContent: example.command }),
      peek.host,
      make("div", { className: "run-ask-actions" },
        make("button", { type: "button", className: "run-deny", textContent: wording.deny, autofocus: true, onclick: deny }),
        make("button", { type: "button", className: "run-allow", textContent: wording.allow, onclick: (event) => { if (event.isTrusted) answer(true); } })));
    dialog.addEventListener("cancel", deny);
    signal?.addEventListener("abort", deny, { once: true });
    addEventListener("hashchange", deny, { once: true });
    document.body.append(dialog);
    dialog.showModal();
  });
}

const OUTPUT_STYLE = `
  pre { margin: 0; padding: 12px 16px; max-height: 45vh; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere;
    font: var(--fs-code, 13px)/1.5 var(--mono); color: var(--code-text, var(--text)); }
  p { margin: 0; padding: 9px 16px; font: 14px/1.45 var(--sans); color: var(--code-dim, var(--text-dim)); }
  pre:empty, p:empty, .md:empty { display: none; }
  .md { padding: 14px 16px; max-height: 60vh; overflow: auto; overflow-wrap: anywhere; font: var(--fs-15, 15px)/1.6 var(--sans); color: var(--text); }
  .md > * { margin: 0 0 12px; padding: 0; font: inherit; color: inherit; }
  .md > :last-child { margin-bottom: 0; }
  .md .md-heading { margin-top: 18px; font-size: 1.05em; }
  .md .md-heading:is([data-level="1"], [data-level="2"]) { margin-top: 24px; padding-top: 14px; border-top: 1px solid var(--line); font-size: 1.2em; }
  .md .companion-sub { margin-left: 20px; }
  .md li { margin: 4px 0; }
  .md blockquote { padding-left: 12px; border-left: 2px solid var(--line); color: var(--text-dim); }
  .md blockquote > * { margin: 0 0 10px; padding: 0; font: inherit; color: inherit; }
  .md blockquote > :last-child { margin: 0; }
  .md :is(ul, ol) { padding-left: 22px; }
  .md a { color: inherit; }
  .md code { padding: 1px 5px; border-radius: 4px; background: color-mix(in srgb, var(--text) 9%, transparent); font: .88em/1.5 var(--mono); }
  .md pre { padding: 10px 12px; max-height: none; border: 1px solid var(--line); border-radius: var(--radius); white-space: pre-wrap; }
  .md pre code { padding: 0; background: none; font: var(--fs-code, 13px)/1.5 var(--mono); }
  .md .md-table { overflow-x: auto; }
  .md table { border-collapse: collapse; overflow-wrap: normal; }
  .md :is(th, td) { padding: 6px 12px 6px 0; border-bottom: 1px solid var(--line); text-align: left; vertical-align: top; }
  .md .md-add { color: var(--add); }
  .md .md-del { color: var(--del); }
  .md :is(.md-at, .md-file) { color: var(--text-dim); }`;

/** The output under a command, out of reach of anything that reads the page's DOM. */
function outputBox(wording, isMarkdown = false) {
  const host = make("div", { className: "run-output" });
  let text = "";
  const shown = make(isMarkdown ? "div" : "pre", { tabIndex: 0, ariaLabel: wording.output, className: isMarkdown ? "md" : "" });
  if (isMarkdown) shown.setAttribute("role", "region");
  const show = () => { if (isMarkdown) shown.innerHTML = renderMarkdown(text); else shown.textContent = text; };
  const note = make("p");
  note.setAttribute("role", "status");
  host.attachShadow({ mode: "closed" }).append(make("style", { textContent: OUTPUT_STYLE }), shown, note);
  return {
    host,
    clear() { text = ""; show(); note.textContent = ""; },
    add(part) { text += part; show(); },
    say(words) { note.textContent = words; },
    text: () => text,
  };
}

/** The key, in this browser only. Without storage it is asked again on each visit. */
function keyStore(name) {
  let kept = "";
  return {
    get() { try { return localStorage.getItem(name) ?? kept; } catch { return kept; } },
    set(value) { kept = value; try { localStorage.setItem(name, value); } catch { /* kept for this visit */ } },
  };
}

/** The field of an example that takes text, or nothing for one that doesn't. */
function inputField(ask) {
  if (!ask) return undefined;
  const area = make("textarea", { rows: 2, maxLength: ask.max, value: ask.value });
  const wrapped = document.createElement("ui-textarea");
  wrapped.setAttribute("auto-resize", "");
  wrapped.append(area);
  return { host: make("label", { className: "run-input" }, make("span", { textContent: ask.label }), wrapped), text: () => area.value.trim() };
}

function runControls({ url, wording, hint, keys }, { id, isPrivate, isMarkdown, command, ask }) {
  const field = inputField(ask);
  const box = outputBox(wording, isMarkdown);
  const input = make("input", { type: "password", autocomplete: "off", placeholder: wording.key, ariaLabel: wording.key });
  const form = make("form", { className: "run-key", hidden: true }, input, make("button", { type: "submit", textContent: wording.save }));
  const askKey = (why) => {
    form.hidden = false;
    return why;
  };
  const reasons = {
    key: () => askKey(wording.wrongKey),
    stopped: () => wording.stopped,
    unreachable: () => wording.unreachable,
  };
  const ending = ({ exit, cut }) => {
    if (cut === "tiempo") return wording.tooLong;
    if (cut === "largo") return wording.tooMuch;
    const said = hint?.(box.text());
    if (said) return said;
    if (exit === 0) return box.text().trim() ? "" : wording.empty;
    return `${wording.exit}: ${exit}`;
  };
  const label = `${wording.label}: ${command}`;
  const example = {
    label, command, isPrivate,
    text: box.text,
    async start(signal) {
      box.clear();
      form.hidden = true;
      const fail = (message) => { box.say(message); return new Error(message); };
      const input = field?.text();
      if (input === "") throw fail(wording.needsInput);
      if (field && input.length > ask.max) throw fail(`${wording.longInput} ${ask.max}`);
      if (!keys.get()) throw fail(askKey(wording.needsKey));
      box.say(wording.running);
      try {
        const end = await runExample(url, { id, input, key: keys.get(), signal, onText: box.add });
        box.say(ending(end));
        return end;
      } catch (error) {
        throw fail(reasons[error.reason]?.() ?? wording[error.reason] ?? error.reason);
      }
    },
  };
  const button = make("button", { type: "button", className: "run-button" });
  button.setAttribute("aria-label", label);
  const host = Object.assign(document.createElement("as-run-button"), { example, wording });
  host.append(button);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!input.value.trim()) return;
    keys.set(input.value.trim());
    input.value = "";
    button.click();
  });
  return [...(field ? [field.host] : []), host, form, box.host];
}

const askOf = ({ dataset }) => (dataset.runInput
  ? { label: dataset.runInput, value: dataset.runValue ?? "", max: Number(dataset.runMax) || INPUT_CHARS }
  : undefined);

export class RunButtons {
  #data;
  constructor(data) { this.#data = Object.freeze(data); }

  /** The buttons of a site whose examples this runner knows. */
  static through(url) {
    return new RunButtons({ url, wording: WORDING, when: () => true, hint: undefined, keyName: "run-button:key" });
  }

  /** The button's words, by name (see WORDING). A name can also be a reason that the runner answers. */
  wording(words) { return new RunButtons({ ...this.#data, wording: { ...this.#data.wording, ...words } }); }
  /** Where the buttons show: only where the reader's device can have the runner. */
  when(test) { return new RunButtons({ ...this.#data, when: test }); }
  /** A line to show under an output that has a known cause: `(output) => string | undefined`. */
  hinting(hint) { return new RunButtons({ ...this.#data, hint }); }
  /** The localStorage name of the key, when it isn't the default. */
  keyIn(keyName) { return new RunButtons({ ...this.#data, keyName }); }

  /** The Docsify plugin, `(hook) => void`. It goes after the theme's codeWindow, as pluginModules do. */
  toDocsifyPlugin() {
    const { when, keyName, ...rest } = this.#data;
    const settings = { ...rest, keys: keyStore(keyName) };
    return (hook) => {
      hook.doneEach(() => {
        if (!when()) return;
        for (const mark of document.querySelectorAll("#main [data-run]")) {
          const frame = (mark.closest("p") ?? mark).nextElementSibling;
          if (!frame?.classList.contains("window") || frame.querySelector("as-run-button")) continue;
          const command = frame.querySelector("pre").textContent.trim();
          frame.append(...runControls(settings, { id: mark.dataset.run, isPrivate: "runPrivate" in mark.dataset, isMarkdown: "runMarkdown" in mark.dataset, command, ask: askOf(mark) }));
        }
      });
    };
  }
}
