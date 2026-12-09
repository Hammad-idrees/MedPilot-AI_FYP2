// What every text model (Grok, Claude) is given for the doctor's voice assistant, and what the browser may send. The system prompt
// and the tool list are fixed here, so a browser cannot change them. The tool list is shared with the Gemini path (voiceTokenService.js).
const { AppError } = require("../utils/errors");
const { SYSTEM_INSTRUCTION, TOOL_DECLARATIONS } = require("./voiceTokenService");

const MAX_MESSAGES = 40;
const MAX_BLOCK_CHARS = 20_000;
const BLOCKS = new Set(["text", "tool_use", "tool_result", "thinking", "redacted_thinking"]);

const SYSTEM = `${SYSTEM_INSTRUCTION} Your reply is read aloud, so write plain sentences: no markdown, lists, symbols or emoji.`;

// Gemini writes schema types in capitals (OBJECT, STRING); the text models want JSON Schema (object, string).
const lowerTypes = (node) => {
  if (Array.isArray(node)) return node.map(lowerTypes);
  if (!node || typeof node !== "object") return node;
  return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, k === "type" && typeof v === "string" ? v.toLowerCase() : lowerTypes(v)]));
};

const TOOLS = TOOL_DECLARATIONS.map((t) => ({
  name: t.name,
  description: t.description,
  input_schema: lowerTypes(t.parameters || { type: "OBJECT", properties: {} }),
}));

/**
 * The conversation between the browser and the server is the same for every model: user and assistant turns made of text,
 * tool_use (the model asks for a tool) and tool_result blocks. Each model's service converts it to its own API.
 */
function validate(messages) {
  if (!Array.isArray(messages) || !messages.length || messages.length > MAX_MESSAGES) {
    throw new AppError(`Send between 1 and ${MAX_MESSAGES} messages.`, 400);
  }
  messages.forEach((m, i) => {
    if (!m || !["user", "assistant"].includes(m.role)) throw new AppError("Each message needs a role of user or assistant.", 400);
    const blocks = typeof m.content === "string" ? [{ type: "text", text: m.content }] : m.content;
    if (!Array.isArray(blocks) || !blocks.length) throw new AppError("A message needs content.", 400);
    for (const b of blocks) {
      if (!b || !BLOCKS.has(b.type)) throw new AppError("That kind of content is not accepted.", 400);
      if (JSON.stringify(b).length > MAX_BLOCK_CHARS) throw new AppError("A message is too long.", 400);
    }
    if (i === 0 && m.role !== "user") throw new AppError("The conversation must start with the doctor.", 400);
  });
  if (messages[messages.length - 1].role !== "user") throw new AppError("The last message must be from the doctor.", 400);
}

const REFUSAL = { stopReason: "refusal", content: [{ type: "text", text: "I can't help with that one. Please use your clinical judgement." }] };

module.exports = { SYSTEM, TOOLS, validate, REFUSAL };
