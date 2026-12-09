import { httpRequest } from "../../../services/httpClient";

export const fetchVoiceToken = (token) => httpRequest("/voice/token", { method: "POST", token });
// "gemini" (Gemini Live, spoken audio both ways) or "grok" / "claude" (speech turned into text, read aloud): chosen by the server.
export const fetchVoiceConfig = (token) => httpRequest("/voice/config", { token });
// One turn of the Grok or Claude assistant: the conversation so far in, the assistant's text and tool calls out.
export const askAssistant = (token, messages) => httpRequest("/voice/chat", { method: "POST", token, body: { messages } });
