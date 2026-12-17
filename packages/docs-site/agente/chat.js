// A companion chat for any docs site: the reader asks from any page and a model answers with the
// site's own tools, quoting and linking the pages it read. This file is the part every site shares;
// each site's docs folder says who the chat is, the steps of each mode and what it knows up front:
//
//   const chat = Chat.forSite(siteTools(source))            // what it reads (agente/sitio.js)
//     .through("/api/chat").model("gemini-4-neon")          // how it talks (OpenAI format)
//     .role(Role.named("docs-site").about(ABOUT))           // who it is
//     .mode(Mode.answer(ANSWER_STEPS))                      // the first mode is the one a conversation starts in
//     .mode(Mode.teach(TEACH_STEPS))
//     .knows(Context.catalog(lines).profile(meMd));         // a public build leaves out .profile
//   const reply = await chat.on("componentes/stepper.md").ask("…");
//
// .onPage(agent) lets it act on the page through UI SDK; in a Docsify site the panel does that
// (chat/panel.js, actingOnPage). The rules that come from the tools are added by chat/prompt.js.
// No DOM here: it runs in Node too (test/chat.test.mjs).
import { composePrompt } from "./chat/prompt.js";
import { toolbox } from "./chat/tools.js";
import { Conversation } from "./chat/conversation.js";

/** Who the chat is: the site's name, a free text about it, and rules of the site's own. */
export class Role {
  #data;
  constructor(data) { this.#data = Object.freeze(data); }
  static named(name) { return new Role({ name, about: "", rules: [] }); }
  about(text) { return new Role({ ...this.#data, about: text }); }
  /** A rule this site adds to the ones that come from the tools. */
  rule(text) { return new Role({ ...this.#data, rules: [...this.#data.rules, text] }); }
  toJSON() { return { ...this.#data, rules: [...this.#data.rules] }; }
}

/** One way to answer: an id, the label the panel's switch shows, and the site's steps for the model. */
export class Mode {
  #data;
  constructor(data) { this.#data = Object.freeze(data); }
  static named(id) { return new Mode({ id, label: id[0].toUpperCase() + id.slice(1), steps: "" }); }
  /** A quick lookup: which page to reach for, and why. */
  static answer(steps) { return Mode.named("answer").steps(steps); }
  /** A lesson: one idea per step, ending with a question. */
  static teach(steps) { return Mode.named("teach").steps(steps); }
  label(text) { return new Mode({ ...this.#data, label: text }); }
  steps(text) { return new Mode({ ...this.#data, steps: text }); }
  toJSON() { return { ...this.#data }; }
}

/** What the chat knows before its first tool call: a catalog of the site (one line per page) and, if the site says so, the reader's profile. */
export class Context {
  #data;
  constructor(data) { this.#data = Object.freeze(data); }
  static catalog(lines) { return new Context({ catalog: [], profile: undefined }).catalog(lines); }
  static profile(markdown) { return new Context({ catalog: [], profile: undefined }).profile(markdown); }
  catalog(lines) { return new Context({ ...this.#data, catalog: [...lines] }); }
  /** The reader's own work, private: an empty text is no profile. */
  profile(markdown) { return new Context({ ...this.#data, profile: markdown?.trim() ? markdown : undefined }); }
  toJSON() { return { catalog: [...this.#data.catalog], profile: this.#data.profile }; }
}

const NO_CONTEXT = Context.catalog([]);

export class Chat {
  #settings;
  // The site's context, once loaded: every conversation of this chat shares it.
  #loaded;

  constructor(settings) { this.#settings = Object.freeze(settings); }

  /** A chat that reads the site through `pages` and `read` (siteTools from agente/sitio.js). */
  static forSite(site) {
    return new Chat({ site, pageAgent: undefined, endpoint: "", model: "", role: undefined, modes: [], knows: NO_CONTEXT });
  }

  #with(changes) { return new Chat({ ...this.#settings, ...changes }); }

  /** Lets the chat see and act on the page open now, through UI SDK's agent (window.agent). */
  onPage(agent) { return this.#with({ pageAgent: agent }); }
  /** The endpoint it posts OpenAI-format requests to, like "/api/chat". */
  through(endpoint) { return this.#with({ endpoint }); }
  model(id) { return this.#with({ model: id }); }
  role(role) { return this.#with({ role: role.toJSON() }); }
  mode(mode) {
    const data = mode.toJSON();
    if (this.#settings.modes.some((m) => m.id === data.id)) throw new Error(`Mode "${data.id}" is already there.`);
    return this.#with({ modes: [...this.#settings.modes, data] });
  }
  /**
   * What it knows up front: a Context, or a function that loads one (fetching the site's lists, say).
   * The function runs at the first question, not when the page loads; if it fails, that question
   * fails and the next one tries again.
   * @param {Context | (() => Promise<Context>)} context
   */
  knows(context) { return this.#with({ knows: context }); }

  /** The modes in order, as the panel's switch shows them. */
  get modes() { return this.#settings.modes.map(({ id, label }) => ({ id, label })); }

  /** The system prompt a turn on this page and in this mode would send. Loads the context if it has to. */
  async systemPrompt({ page, mode }) {
    this.#missing(true);
    const chosen = this.#settings.modes.find((m) => m.id === mode);
    if (!chosen) throw new Error(`No mode "${mode}". Modes: ${this.#settings.modes.map((m) => m.id).join(", ")}.`);
    return composePrompt({
      role: this.#settings.role,
      toolNames: this.#tools().names,
      context: (await this.#context()).toJSON(),
      mode: chosen,
      page,
    });
  }

  /** A new conversation with a reader on this page. Throws, naming everything missing, if the chat can't talk yet. */
  on(page) {
    this.#missing(false);
    return new Conversation({
      settings: this.#settings,
      systemPrompt: (at) => this.systemPrompt(at),
      tools: () => this.#tools(),
    }, page);
  }

  #tools() { return toolbox(this.#settings.site, this.#settings.pageAgent); }

  #context() {
    const { knows } = this.#settings;
    if (knows instanceof Context) return Promise.resolve(knows);
    this.#loaded ||= Promise.resolve().then(knows).then((context) => {
      if (!(context instanceof Context)) throw new Error("knows(): the function must return a Context.");
      return context;
    }).catch((error) => {
      this.#loaded = undefined;
      throw error;
    });
    return this.#loaded;
  }

  /** Throws naming what the chat still needs; a prompt alone needs no endpoint or model. */
  #missing(promptOnly) {
    const s = this.#settings;
    const missing = [
      !s.site?.tools && "Chat.forSite(siteTools(source))",
      !promptOnly && !s.endpoint && "through(endpoint)",
      !promptOnly && !s.model && "model(id)",
      !s.role && "role(Role.named(…))",
      !s.modes.length && "at least one mode(Mode.…)",
    ].filter(Boolean);
    if (missing.length) throw new Error(`The chat is missing: ${missing.join(", ")}.`);
  }
}
