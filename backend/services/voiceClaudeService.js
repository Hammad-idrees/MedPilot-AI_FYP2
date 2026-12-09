// The doctor's voice assistant when Claude is the model. Claude takes text, not audio, so the browser turns speech into text
// (or the doctor types) and reads the answer aloud; this service is the "brain" in between. It is stateless: the browser keeps
// the conversation and runs the tools itself against the doctor's own login (frontend/src/features/voice/tools/registry.js).
const { getClient, toAppError } = require("./claudeClient");
const logger = require("../utils/logger");
const { SYSTEM, TOOLS, validate, REFUSAL } = require("./voiceChatCommon");

const DEFAULT_MODEL = "claude-sonnet-5-5";
const SERVICE = "voice assistant";

const model = () => (process.env.VOICE_CLAUDE_MODEL || DEFAULT_MODEL).trim();

/**
 * One turn of the assistant: returns the assistant's content blocks (text to speak and/or tool calls) for the browser to act on.
 * Thinking blocks are passed back untouched, because the model expects to see them again on the next request.
 */
async function respond(messages, { client } = {}) {
  validate(messages);
  let response;
  try {
    response = await (client || getClient(SERVICE)).beta.messages.create({
      model: model(),
      max_tokens: 1024,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: SYSTEM,
      tools: TOOLS,
      tool_choice: { type: "auto" },
      messages,
      output_config: { effort: "low" }, // a spoken answer is short: speed matters more than depth
    });
  } catch (error) {
    throw toAppError(error, SERVICE);
  }

  logger.info("voice: claude answered", {
    model: response.model,
    stopReason: response.stop_reason,
    inputTokens: response.usage?.input_tokens,
    outputTokens: response.usage?.output_tokens,
  });

  if (response.stop_reason === "refusal") return REFUSAL;
  return { stopReason: response.stop_reason, content: response.content };
}

module.exports = { respond };
