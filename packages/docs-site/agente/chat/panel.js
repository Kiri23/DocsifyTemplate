// The companion chat as a Docsify plugin: a site builds its chat (agente/chat.js), describes the panel
// here and lists the module in window.$docsify.pluginModules (site.js treats every export of that
// module as a plugin, so it exports only what toDocsifyPlugin returns):
//
//   export const companion = Panel.for(chat)
//     .titled("Pregunta a docs-site")
//     .suggesting(["¿Cómo agrego un componente?"])
//     .wording({ send: "Enviar", busy: "Pensando…" })
//     .actingOnPage()
//     .toDocsifyPlugin();
//
// The plugin draws the panel (chat/view.js; its styles are the theme's plugins/companion.css), keeps one conversation per visit, tells
// it the page on every route change, and puts window.companionChat.transcript() on the page for a
// person or an agent checking what the chat did.
import { createView } from "./view.js";

// Every word the panel shows, in English; a site passes its own in wording().
const WORDING = {
  launcher: "Ask",
  send: "Send",
  busy: "Thinking…",
  placeholder: "Ask about this site…",
  reset: "New",
  resetTitle: "Start a new conversation",
  close: "Close",
  on: "On",
  empty: "Ask how the pages of this site connect, or which one fits what you are doing. Answers link the pages they come from.",
};

export class Panel {
  #data;
  constructor(data) { this.#data = Object.freeze(data); }

  /** A panel for this chat (agente/chat.js). */
  static for(chat) {
    return new Panel({ chat, title: "Ask", suggestions: [], wording: WORDING, actsOnPage: false });
  }

  titled(text) { return new Panel({ ...this.#data, title: text }); }
  /** Questions the empty panel offers as buttons. */
  suggesting(questions) { return new Panel({ ...this.#data, suggestions: [...questions] }); }
  /** The panel's words, by name (see WORDING); the ones not given stay in English. */
  wording(words) { return new Panel({ ...this.#data, wording: { ...this.#data.wording, ...words } }); }
  /**
   * Lets the chat act on the page through UI SDK's agent. The agent only exists once site.js has
   * made its plugins (plugins/ui-sdk.js), after this module loaded, so the plugin hands it over at mount.
   */
  actingOnPage() { return new Panel({ ...this.#data, actsOnPage: true }); }

  /** The Docsify plugin, `(hook, vm) => void`. */
  toDocsifyPlugin() {
    const { chat: base, title, suggestions, wording, actsOnPage } = this.#data;
    return (hook, vm) => {
      let chat;
      let conversation;
      let view;
      const page = () => vm.route?.file || "README.md";

      const ask = async (question) => {
        view.addQuestion(question);
        view.setBusy(true);
        try {
          const reply = await conversation.ask(question, { onToolCall: (call) => view.addToolCall(call) });
          view.addAnswer(reply.text);
        } catch (error) {
          view.addError(error.message);
        } finally {
          view.setBusy(false);
        }
      };

      hook.mounted(() => {
        chat = actsOnPage && window.agent ? base.onPage(window.agent) : base;
        conversation = chat.on(page());
        view = createView({
          title,
          suggestions,
          wording,
          modes: chat.modes,
          mode: conversation.mode,
          onAsk: ask,
          onMode: (id) => conversation.switchMode(id),
          onReset: () => {
            const mode = conversation.mode;
            conversation = chat.on(page()).switchMode(mode);
          },
        });
        // The first page may be drawn before this runs, so the panel says where it is right away.
        view.setPage(page());
        window.companionChat = { transcript: () => conversation.transcript() };
      });
      hook.doneEach(() => {
        conversation?.movedTo(page());
        view?.setPage(page());
      });
    };
  }
}
