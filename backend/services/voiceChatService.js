// Picks the model for the doctor's voice assistant and hands the conversation to it.
//  - grok (default): xAI Grok, with XAI_API_KEY
//  - claude: Anthropic Claude, with ANTHROPIC_API_KEY (the secondary option)
//  - gemini: Gemini Live, spoken audio both ways (optional; it has its own route, voiceTokenService.js)
// VOICE_PROVIDER chooses. Left empty, the first model whose key is set is used (Grok, then Claude); with no key at all it is Grok,
// so the page says which key is missing.
const grokService = require("./voiceGrokService");
const claudeService = require("./voiceClaudeService");

function provider() {
  const asked = (process.env.VOICE_PROVIDER || "").trim().toLowerCase();
  if (["grok", "claude", "gemini"].includes(asked)) return asked;
  if (process.env.XAI_API_KEY) return "grok";
  if (process.env.ANTHROPIC_API_KEY) return "claude";
  return "grok";
}

/** One turn from whichever text model is selected. `deps` lets tests inject a fake client. */
function respond(messages, deps) {
  return provider() === "claude" ? claudeService.respond(messages, deps) : grokService.respond(messages, deps);
}

module.exports = { provider, respond };
