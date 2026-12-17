// The companion chat on screen: a button at the bottom right that opens a panel (a side panel on a
// wide screen, the whole screen on a phone) with the mode switch, the conversation, each tool call the
// model made, and the box to ask. It holds no conversation; chat/panel.js tells it what to show.
// Styles in theme/themes/promptbench/plugins/companion.css. Ported from pstack-skills (docs/theme/chat/view.js, #20), with every
// visible word coming from the site.
import { renderMarkdown } from "./markdown.js";

// How much of a tool's result the panel shows under its call.
const STEP_PREVIEW = 1200;

const el = (tag, props = {}, children = []) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

// A tool call in one line: the tool and what it was asked for.
function stepLabel({ name, input }) {
  const where = [input?.page, input?.section].filter(Boolean).join(" § ");
  const detail = where || input?.text || (input?.steps ? `${input.steps.length} step(s)` : "");
  return detail ? `${name} · ${detail}` : name;
}

/**
 * @param {{
 *   title: string, suggestions: string[], wording: Record<string, string>,
 *   modes: { id: string, label: string }[], mode: string,
 *   onAsk(text: string): void, onMode(id: string): void, onReset(): void,
 * }} options
 */
export function createView({ title, suggestions, wording, modes, mode, onAsk, onMode, onReset }) {
  const launcher = el("button", { type: "button", className: "companion-launcher", textContent: wording.launcher });
  launcher.setAttribute("aria-expanded", "false");
  launcher.setAttribute("aria-controls", "companion-chat");

  const modeButtons = modes.map((m) => {
    const b = el("button", { type: "button", textContent: m.label });
    b.dataset.mode = m.id;
    b.setAttribute("aria-pressed", String(m.id === mode));
    b.addEventListener("click", () => {
      for (const other of modeButtons) other.setAttribute("aria-pressed", String(other === b));
      onMode(m.id);
      input.focus();
    });
    return b;
  });
  const close = el("button", { type: "button", className: "companion-icon companion-close", textContent: "×", title: wording.close });
  const reset = el("button", { type: "button", className: "companion-icon", textContent: wording.reset, title: wording.resetTitle });
  const where = el("p", { className: "companion-where" });
  const log = el("div", { className: "companion-log" });
  log.setAttribute("aria-live", "polite");
  const input = el("textarea", { rows: 2, placeholder: wording.placeholder });
  input.setAttribute("aria-label", wording.placeholder);
  const send = el("button", { type: "submit", className: "companion-send", textContent: wording.send });
  const form = el("form", { className: "companion-form" }, [input, send]);
  const panel = el("aside", { id: "companion-chat", className: "companion", hidden: true }, [
    el("header", { className: "companion-head" }, [
      el("h2", { className: "companion-title", textContent: title }),
      modes.length > 1 ? el("div", { className: "companion-modes", role: "group" }, modeButtons) : "",
      reset,
      close,
    ]),
    where,
    log,
    form,
  ]);
  panel.setAttribute("aria-label", title);

  const setOpen = (open) => {
    panel.hidden = !open;
    launcher.setAttribute("aria-expanded", String(open));
    document.documentElement.classList.toggle("companion-open", open);
    if (open) input.focus();
  };
  const scroll = () => { log.scrollTop = log.scrollHeight; };
  const ask = (text) => {
    if (!text.trim() || send.disabled) return;
    input.value = "";
    onAsk(text.trim());
  };

  function showSuggestions() {
    log.replaceChildren(el("div", { className: "companion-empty" }, [
      el("p", { textContent: wording.empty }),
      ...suggestions.map((s) => {
        const b = el("button", { type: "button", className: "companion-suggestion", textContent: s });
        b.addEventListener("click", () => ask(s));
        return b;
      }),
    ]));
  }

  launcher.addEventListener("click", () => setOpen(panel.hidden));
  close.addEventListener("click", () => setOpen(false));
  reset.addEventListener("click", () => { onReset(); showSuggestions(); });
  form.addEventListener("submit", (e) => { e.preventDefault(); ask(input.value); });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); ask(input.value); }
  });
  // On a phone the panel covers the page, so following a link closes it to show the page.
  log.addEventListener("click", (e) => {
    if (e.target.closest('a[href^="#/"]') && matchMedia("(max-width: 639px)").matches) setOpen(false);
  });
  document.body.append(launcher, panel);
  showSuggestions();

  return {
    setPage(file) { where.textContent = `${wording.on} ${file}`; },
    addQuestion(text) {
      log.querySelector(".companion-empty")?.remove();
      log.append(el("div", { className: "companion-msg companion-user", textContent: text }));
      scroll();
    },
    addToolCall(call) {
      const result = JSON.stringify(call.result, null, 1) ?? "";
      log.append(el("details", { className: "companion-step" }, [
        el("summary", { textContent: stepLabel(call) }),
        el("pre", { textContent: result.length > STEP_PREVIEW ? `${result.slice(0, STEP_PREVIEW)}…` : result }),
      ]));
      scroll();
    },
    addAnswer(markdown) {
      const bubble = el("div", { className: "companion-msg companion-answer" });
      bubble.innerHTML = renderMarkdown(markdown);
      log.append(bubble);
      scroll();
    },
    addError(text) {
      log.append(el("div", { className: "companion-msg companion-error", textContent: text }));
      scroll();
    },
    setBusy(busy) {
      send.disabled = busy;
      send.textContent = busy ? wording.busy : wording.send;
      panel.classList.toggle("companion-busy", busy);
    },
  };
}
