// The tools the companion chat's model can call, in OpenAI's format, and how each one runs:
//
// - pages and read, from agente/sitio.js: the whole site, read-only;
// - snapshot, query and act, from UI SDK's agent that plugins/ui-sdk.js puts on the page: the
//   components of the page open now, so the chat can open a node of the map or a section.
//
// When both offer a tool with the same name, the site's wins. chat/conversation.js builds this for
// each turn and calls `call` for every tool the model asks for.

/** A tool as sitio.js and UI SDK describe it, in the shape a chat request carries. */
const asFunction = (tool) => ({
  type: "function",
  function: { name: tool.name, description: tool.description, parameters: tool.inputSchema || { type: "object", properties: {} } },
});

/**
 * @param {{ tools: object[], call(name: string, input: object): unknown }} site siteTools(source)
 * @param {{ tools: object[] } | undefined} pageAgent UI SDK's agent, when the chat may act on the page
 */
export function toolbox(site, pageAgent) {
  const siteNames = new Set(site.tools.map((t) => t.name));
  const pageTools = (pageAgent?.tools || []).filter((t) => !siteNames.has(t.name));
  const names = [...siteNames, ...pageTools.map((t) => t.name)];
  return {
    names,
    schemas: [...site.tools, ...pageTools].map(asFunction),
    /** Runs one tool. An unknown name or a tool that throws comes back as `{ error }` for the model. */
    async call(name, input) {
      try {
        if (siteNames.has(name)) return await site.call(name, input);
        if (pageTools.some((t) => t.name === name)) return await pageAgent[name](input);
        return { error: `No tool "${name}". Tools: ${names.join(", ")}.` };
      } catch (error) {
        return { error: String(error?.message || error) };
      }
    },
  };
}
