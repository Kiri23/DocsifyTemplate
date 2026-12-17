// One conversation of the companion chat with a reader: what was asked and answered, the page the
// reader is on and the mode they picked. The caller holds it (the panel keeps one per visit, a test
// makes its own); nothing about it lives anywhere else.
//
// agente/chat.js makes one with chat.on(page). Each ask runs a turn (chat/turn.js) with the system
// prompt of that moment (chat/prompt.js) and keeps the turn only when it ended with an answer, so a
// failed turn leaves no half question behind.
import { runTurn } from "./turn.js";

export class Conversation {
  #chat;
  #page;
  #mode;
  #messages = [];
  #transcript = [];
  #busy = false;

  /**
   * @param {{ settings: object, systemPrompt(at: { page: string, mode: string }): Promise<string>, tools(): object }} chat
   *   what agente/chat.js passes in
   * @param {string} page
   */
  constructor(chat, page) {
    this.#chat = chat;
    this.#page = page;
    this.#mode = chat.settings.modes[0].id;
  }

  /** The page the next turn tells the model the reader is on. */
  get page() { return this.#page; }

  /** The mode the next turn answers in. */
  get mode() { return this.#mode; }

  /** The reader opened another page; the next turn carries it. */
  movedTo(page) {
    this.#page = page;
    return this;
  }

  /** The reader picked another mode; throws on a mode the chat does not have. */
  switchMode(id) {
    const ids = this.#chat.settings.modes.map((m) => m.id);
    if (!ids.includes(id)) throw new Error(`No mode "${id}". Modes: ${ids.join(", ")}.`);
    this.#mode = id;
    return this;
  }

  /**
   * Asks one question and waits for the answer. The page and mode are the ones set when it starts.
   * @param {string} question
   * @param {{ onToolCall?(call: { name: string, input: object, result: unknown }): void }} [options]
   * @returns {Promise<{ text: string, toolCalls: { name: string, input: object, result: unknown }[] }>}
   */
  async ask(question, { onToolCall } = {}) {
    if (this.#busy) throw new Error("A question is still being answered; ask again when it ends.");
    this.#busy = true;
    const page = this.#page;
    const mode = this.#mode;
    this.#transcript.push({ role: "user", page, mode, text: question });
    try {
      const { endpoint, model } = this.#chat.settings;
      const turn = await runTurn({
        endpoint,
        model,
        system: await this.#chat.systemPrompt({ page, mode }),
        messages: [...this.#messages, { role: "user", content: question }],
        tools: this.#chat.tools(),
        onToolCall: (call) => {
          this.#transcript.push({ role: "tool", ...call });
          onToolCall?.(call);
        },
      });
      this.#messages = turn.messages;
      this.#transcript.push({ role: "assistant", text: turn.text });
      return { text: turn.text, toolCalls: turn.toolCalls };
    } catch (error) {
      this.#transcript.push({ role: "error", text: error.message });
      throw error;
    } finally {
      this.#busy = false;
    }
  }

  /** A copy of every question, tool call, answer and error so far, for a person or an agent checking what the chat did. */
  transcript() {
    return structuredClone(this.#transcript);
  }
}
