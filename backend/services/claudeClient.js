// The one place MedPilot talks to Claude (Anthropic API): the client, the test guard, error mapping and a
// structured-output call. Every caller (diagnosis, treatment advice, guideline drafting) sends de-identified
// data only and gets back JSON constrained to its own schema.
const Anthropic = require("@anthropic-ai/sdk");
const logger = require("../utils/logger");
const { AppError } = require("../utils/errors");

const DEFAULT_MODEL = "claude-sonnet-5-5";

function claudeModel() {
  return (process.env.DIAGNOSIS_MODEL || DEFAULT_MODEL).trim();
}

function timeoutMs() {
  const n = Number(process.env.DIAGNOSIS_TIMEOUT_MS);
  return Number.isFinite(n) && n > 0 ? n : 120_000;
}

// The real API is never used under test, even if a key reaches process.env (Prisma's client, for one, reads
// backend/.env when it is first required). Tests inject a fake client instead.
const apiKey = () => (process.env.NODE_ENV === "test" ? "" : process.env.ANTHROPIC_API_KEY || "");

let sharedClient = null;
function getClient(service = "Claude diagnosis service") {
  if (!apiKey()) {
    throw new AppError(`The ${service} is not configured (ANTHROPIC_API_KEY is not set).`, 503);
  }
  if (!sharedClient) sharedClient = new Anthropic({ apiKey: apiKey(), timeout: timeoutMs(), maxRetries: 2 });
  return sharedClient;
}

/** Maps an SDK error to a clear AppError for the page. `service` names what failed, e.g. "Claude diagnosis service". */
function toAppError(error, service = "Claude diagnosis service") {
  if (error instanceof AppError) return error;
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    logger.error("claude: API key rejected", { status: error.status });
    return new AppError(`The ${service} rejected the server's API key. Ask the administrator to check ANTHROPIC_API_KEY.`, 502);
  }
  if (error instanceof Anthropic.RateLimitError) {
    return new AppError(`The ${service} is busy. Please try again in a minute.`, 503);
  }
  if (error instanceof Anthropic.APIConnectionTimeoutError) {
    return new AppError(`The ${service} took too long to answer. Please try again.`, 504);
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return new AppError(`Could not reach the ${service}. Check the server's internet connection.`, 503);
  }
  if (error instanceof Anthropic.APIError) {
    logger.error("claude: API error", { status: error.status, message: error.message });
    const busy = error.status === 529 || error.status >= 500;
    return new AppError(
      busy ? `The ${service} is temporarily unavailable. Please try again shortly.` : `The ${service} request was rejected. The details are in the server log.`,
      busy ? 503 : 502,
    );
  }
  logger.error("claude: unexpected error", { message: error?.message });
  return new AppError(`The ${service} failed unexpectedly.`, 502);
}

/**
 * One structured-output request. Returns the parsed JSON (shape guaranteed by `schema`) and the model that answered.
 * A declined, cut-off or unreadable answer is an error, never a made-up result.
 * @param {{ system: string, user: string, schema: object, label: string, service?: string,
 *           maxTokens?: number, effort?: string, refusalMessage?: string, client?: object }} request
 */
async function requestStructured({ system, user, schema, label, service, maxTokens = 16000, effort = "high", refusalMessage, client }) {
  const model = claudeModel();
  let response;
  try {
    response = await (client || getClient(service)).beta.messages.create({
      model,
      max_tokens: maxTokens,
      // Re-runs a declined request on Anthropic's recommended fallback model.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system,
      messages: [{ role: "user", content: user }],
      output_config: { effort, format: { type: "json_schema", schema } },
    });
  } catch (error) {
    throw toAppError(error, service);
  }

  logger.info(`claude: ${label} answered`, {
    model: response.model,
    stopReason: response.stop_reason,
    inputTokens: response.usage?.input_tokens,
    outputTokens: response.usage?.output_tokens,
  });

  if (response.stop_reason === "refusal") {
    logger.warn(`claude: ${label} declined`, { category: response.stop_details?.category });
    throw new AppError(refusalMessage || "The AI declined this request. Please rely on clinical judgement.", 422);
  }
  if (response.stop_reason === "max_tokens") {
    throw new AppError("The AI answer was cut off before it finished. Please try again.", 502);
  }

  const text = response.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  try {
    return { parsed: JSON.parse(text), model: response.model || model };
  } catch {
    logger.error(`claude: ${label} reply was not valid JSON`, { length: text.length });
    throw new AppError("The AI returned an unreadable answer. Please try again.", 502);
  }
}

module.exports = { Anthropic, apiKey, getClient, toAppError, requestStructured, claudeModel };
