// The doctor's voice assistant when Grok (xAI) is the model. Same job as voiceClaudeService.js: the browser sends the conversation as text,
// this service asks the model, and the answer (text and tool calls) goes back for the browser to speak and run.
// xAI's chat API follows the OpenAI format, so the browser's blocks are converted to it and back. Plain fetch: no extra package.
const { AppError } = require("../utils/errors");
const logger = require("../utils/logger");
const { SYSTEM, TOOLS, validate, REFUSAL } = require("./voiceChatCommon");

const DEFAULT_MODEL = "grok-4-1-fast-non-reasoning"; // fast and cheap; check the current id in the xAI console and set VOICE_GROK_MODEL
const DEFAULT_BASE_URL = "https://api.x.ai/v1";
const SERVICE = "voice assistant (Grok)";

const model = () => (process.env.VOICE_GROK_MODEL || DEFAULT_MODEL).trim();
const baseUrl = () => (process.env.XAI_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, "");
// Like the Claude client: the real API is never used under test, even if a key reaches process.env.
const apiKey = () => (process.env.NODE_ENV === "test" ? "" : process.env.XAI_API_KEY || "");
const timeoutMs = () => {
  const n = Number(process.env.VOICE_TIMEOUT_MS);
  return Number.isFinite(n) && n > 0 ? n : 60_000;
};

const FUNCTIONS = TOOLS.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.input_schema } }));

/** The browser's blocks (text, tool_use, tool_result) to OpenAI-style messages. Thinking blocks belong to Claude and are dropped. */
function toChatMessages(messages) {
  const out = [{ role: "system", content: SYSTEM }];
  for (const m of messages) {
    const blocks = typeof m.content === "string" ? [{ type: "text", text: m.content }] : m.content;
    const text = blocks.filter((b) => b.type === "text").map((b) => b.text).join("\n");
    if (m.role === "user") {
      for (const b of blocks.filter((x) => x.type === "tool_result")) {
        out.push({ role: "tool", tool_call_id: b.tool_use_id, content: typeof b.content === "string" ? b.content : JSON.stringify(b.content ?? "") });
      }
      if (text) out.push({ role: "user", content: text });
    } else {
      const calls = blocks.filter((b) => b.type === "tool_use").map((b) => ({ id: b.id, type: "function", function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) } }));
      out.push({ role: "assistant", content: text || null, ...(calls.length ? { tool_calls: calls } : {}) });
    }
  }
  return out;
}

const parseArguments = (raw) => {
  try {
    const parsed = JSON.parse(raw || "{}");
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {}; // an unreadable call runs with no arguments and the tool asks for what is missing
  }
};

/** An OpenAI-style assistant message back to the browser's blocks. */
function toBlocks(message) {
  const blocks = [];
  if (message.content) blocks.push({ type: "text", text: String(message.content) });
  for (const call of message.tool_calls || []) {
    blocks.push({ type: "tool_use", id: call.id, name: call.function?.name, input: parseArguments(call.function?.arguments) });
  }
  return blocks;
}

function httpError(status) {
  if (status === 401 || status === 403) {
    logger.error("grok: API key rejected", { status });
    return new AppError(`The ${SERVICE} rejected the server's API key. Ask the administrator to check XAI_API_KEY.`, 502);
  }
  if (status === 429) return new AppError(`The ${SERVICE} is busy. Please try again in a minute.`, 503);
  if (status >= 500) return new AppError(`The ${SERVICE} is temporarily unavailable. Please try again shortly.`, 503);
  logger.error("grok: request rejected", { status });
  return new AppError(`The ${SERVICE} request was rejected. The details are in the server log (check VOICE_GROK_MODEL).`, 502);
}

/** One turn of the assistant, the same contract as voiceClaudeService.respond. `fetchImpl` is for tests. */
async function respond(messages, { fetchImpl } = {}) {
  validate(messages);
  const key = apiKey();
  if (!key) throw new AppError(`The ${SERVICE} is not configured (XAI_API_KEY is not set).`, 503);

  let res;
  try {
    res = await (fetchImpl || fetch)(`${baseUrl()}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: model(), messages: toChatMessages(messages), tools: FUNCTIONS, tool_choice: "auto", max_tokens: 1024 }),
      signal: AbortSignal.timeout(timeoutMs()),
    });
  } catch (error) {
    if (error?.name === "TimeoutError" || error?.name === "AbortError") throw new AppError(`The ${SERVICE} took too long to answer. Please try again.`, 504);
    throw new AppError(`Could not reach the ${SERVICE}. Check the server's internet connection.`, 503);
  }
  if (!res.ok) throw httpError(res.status);

  let data;
  try {
    data = await res.json();
  } catch {
    throw new AppError(`The ${SERVICE} returned an unreadable answer. Please try again.`, 502);
  }
  const choice = data?.choices?.[0];
  logger.info("voice: grok answered", { model: data?.model, finishReason: choice?.finish_reason, inputTokens: data?.usage?.prompt_tokens, outputTokens: data?.usage?.completion_tokens });
  if (!choice?.message) throw new AppError(`The ${SERVICE} returned an empty answer. Please try again.`, 502);
  if (choice.finish_reason === "content_filter") return REFUSAL;

  const content = toBlocks(choice.message);
  if (!content.length) throw new AppError(`The ${SERVICE} gave no answer. Please try again.`, 502);
  const stopReason = choice.message.tool_calls?.length ? "tool_use" : choice.finish_reason === "length" ? "max_tokens" : "end_turn";
  return { stopReason, content };
}

module.exports = { respond, toChatMessages, toBlocks };
