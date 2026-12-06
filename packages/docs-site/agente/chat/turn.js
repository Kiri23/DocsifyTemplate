// One turn of the companion chat: send the conversation to the model, run the tools it asks for, send
// their results back, and repeat until it answers in words. The model speaks OpenAI's chat format
// through an endpoint the site names (a same-origin path whose server adds the provider's token, so
// no key reaches the browser).
//
// Each tool call's id goes back exactly as it came: llm-endpoint carries Gemini's thought signature
// inside it, and Gemini refuses the next turn without it.
// chat/conversation.js runs one turn per question and keeps the messages only when the turn ends well.

// How many times the model may ask for tools in one turn before the turn fails.
export const MAX_ROUNDS = 8;
// The longest tool result the model gets back, in characters: a whole page fits, a dump of the site does not.
export const MAX_RESULT = 14000;

const clip = (text) => (text.length > MAX_RESULT ? `${text.slice(0, MAX_RESULT)}\n…(cut at ${MAX_RESULT} characters)` : text);

function parseArgs(raw) {
  try { return raw ? JSON.parse(raw) : {}; } catch { return {}; }
}

/** Posts one request to the endpoint; an answer that is not 2xx becomes an error with the server's message. */
async function post(endpoint, body) {
  const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const reply = await response.json().catch(() => null);
  if (!response.ok) throw new Error(reply?.error?.message || `The chat server answered ${response.status}.`);
  return reply;
}

/**
 * @param {{
 *   endpoint: string, model: string, system: string,
 *   messages: object[],
 *   tools: { schemas: object[], call(name: string, input: object): Promise<unknown> },
 *   onToolCall?(call: { name: string, input: object, result: unknown }): void,
 * }} turn  `messages` is the conversation so far, ending with the reader's question; it is not changed.
 * @returns {Promise<{ text: string, messages: object[], toolCalls: object[] }>} the answer, the
 *   conversation with this turn added, and every tool call the model made
 */
export async function runTurn({ endpoint, model, system, messages, tools, onToolCall }) {
  const added = [];
  const toolCalls = [];
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const reply = await post(endpoint, { model, messages: [{ role: "system", content: system }, ...messages, ...added], tools: tools.schemas });
    const message = reply?.choices?.[0]?.message;
    if (!message) throw new Error(reply?.error?.message || "The model sent no answer.");
    const calls = message.tool_calls || [];
    if (!calls.length) {
      const text = message.content ?? "";
      return { text, messages: [...messages, ...added, { role: "assistant", content: text }], toolCalls };
    }
    added.push({ role: "assistant", content: message.content ?? null, tool_calls: calls });
    for (const call of calls) {
      const name = call.function?.name;
      const input = parseArgs(call.function?.arguments);
      const result = await tools.call(name, input);
      const step = { name, input, result };
      toolCalls.push(step);
      onToolCall?.(step);
      added.push({ role: "tool", tool_call_id: call.id, content: clip(JSON.stringify(result ?? null)) });
    }
  }
  throw new Error(`The chat stopped after ${MAX_ROUNDS} rounds of tool calls without an answer. Ask again, more narrowly.`);
}
