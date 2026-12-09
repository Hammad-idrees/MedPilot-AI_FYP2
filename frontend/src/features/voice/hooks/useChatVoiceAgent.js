// The voice assistant when Grok or Claude is the model. Same shape as useVoiceAgent (Gemini Live), so the widget does not care which one runs.
// These models take text, not audio: the browser's speech recognition turns the doctor's voice into text (or the doctor types), the
// text goes to the server, the model answers with text and tool calls, the tools run here (registry.js), and the answer is read aloud.
import { useCallback, useEffect, useRef, useState } from "react";
import { askAssistant } from "../services/voiceService";

const MAX_STEPS = 6; // tool rounds in one request: a guard against a loop
const MAX_MESSAGES = 36; // the server accepts 40
const LANGUAGES = { en: { label: "English", speech: "en-US" }, ur: { label: "Urdu", speech: "ur-PK" } };

const recognitionClass = () => (typeof window === "undefined" ? null : window.SpeechRecognition || window.webkitSpeechRecognition || null);

// Ask for the microphone ourselves before speech recognition starts. The browser then shows its permission prompt, and a refusal comes
// with the real reason (blocked for the site, blocked by the operating system, no microphone, page not on https) instead of a bare "not-allowed".
async function checkMicrophone() {
  if (typeof window !== "undefined" && window.isSecureContext === false) {
    return "The microphone only works on https:// or http://localhost. Open the app at http://localhost:5173 (not an IP address), or use https.";
  }
  const media = typeof navigator === "undefined" ? null : navigator.mediaDevices;
  if (!media?.getUserMedia) return null; // cannot check here: let speech recognition try
  try {
    const stream = await media.getUserMedia({ audio: true });
    stream.getTracks().forEach((track) => track.stop());
    return null;
  } catch (err) {
    if (err?.name === "NotFoundError" || err?.name === "OverconstrainedError") return "No microphone was found. You can type your request instead.";
    if (err?.name === "NotReadableError") return "The microphone is in use by another app. Close it and try again, or type your request.";
    return "Microphone access is blocked. Click the lock icon next to the address, set Microphone to Allow and reload; on a Mac also allow the browser in System Settings > Privacy & Security > Microphone. Or type your request.";
  }
}
const isText = (m) => m.role === "user" && typeof m.content === "string";

// Keep the conversation short without cutting a tool call away from its result: start again at a message the doctor typed or said.
function trimmed(messages) {
  if (messages.length <= MAX_MESSAGES) return [...messages];
  const from = messages.findIndex((m, i) => i >= messages.length - MAX_MESSAGES && isText(m));
  return from === -1 ? messages.slice(-1) : messages.slice(from); // slice copies too
}

export function useChatVoiceAgent({ token, onToolCall }) {
  const [status, setStatus] = useState("idle"); // idle | listening | thinking | speaking
  const [error, setError] = useState(null);
  const [caption, setCaption] = useState({ who: null, text: "" });
  const [language, setLanguage] = useState("en");
  const toolRef = useRef(onToolCall);
  const langRef = useRef(language);
  const session = useRef(null); // { messages, queue, recognition, busy }
  useEffect(() => {
    toolRef.current = onToolCall;
    langRef.current = language;
  }, [onToolCall, language]);

  const canListen = Boolean(recognitionClass());

  const speak = useCallback(
    (text, current) =>
      new Promise((resolve) => {
        const synth = typeof window === "undefined" ? null : window.speechSynthesis;
        if (!synth || typeof SpeechSynthesisUtterance === "undefined") return resolve();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = LANGUAGES[langRef.current].speech;
        utterance.onend = resolve;
        utterance.onerror = resolve;
        if (session.current === current) setStatus("speaking");
        synth.speak(utterance);
      }),
    [],
  );

  const listen = useCallback((current) => {
    const SR = recognitionClass();
    if (!SR || session.current !== current || current.busy || current.recognition) return;
    const recognition = new SR();
    recognition.lang = LANGUAGES[langRef.current].speech;
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.onresult = (event) => {
      let heard = "";
      let final = false;
      for (const result of Array.from(event.results)) {
        heard += result[0].transcript;
        final = final || result.isFinal;
      }
      if (session.current !== current) return;
      setCaption({ who: "you", text: heard });
      if (final && heard.trim()) current.submit(heard.trim());
    };
    recognition.onerror = (event) => {
      if (session.current !== current) return;
      if (event.error === "not-allowed" || event.error === "service-not-allowed") current.stopListening = true;
      if (event.error === "not-allowed") current.fail("Microphone permission was refused. Allow it in the browser, or type your request.");
      else if (event.error === "service-not-allowed") current.fail("This browser's speech recognition is switched off or unavailable (the microphone itself is allowed). Use Google Chrome, or in Safari turn on Dictation in System Settings > Keyboard. You can type your request instead.");
      else if (event.error === "network") current.fail("Speech recognition needs an internet connection. You can type your request instead.");
      else if (event.error === "audio-capture") current.fail("No microphone was found. You can type your request instead.");
      if (event.error === "network" || event.error === "audio-capture") current.stopListening = true;
    };
    recognition.onend = () => {
      if (current.recognition === recognition) current.recognition = null;
      if (session.current === current && !current.busy && !current.stopListening) setTimeout(() => listen(current), 250); // keep listening between requests
    };
    current.recognition = recognition;
    try {
      recognition.start();
    } catch {
      current.recognition = null;
    }
  }, []);

  const teardown = useCallback(() => {
    const current = session.current;
    session.current = null;
    if (!current) return;
    try {
      current.recognition?.abort();
    } catch {
      // already stopped
    }
    if (typeof window !== "undefined") window.speechSynthesis?.cancel();
  }, []);

  const stop = useCallback(() => {
    teardown();
    setStatus("idle");
    setCaption({ who: null, text: "" });
  }, [teardown]);

  useEffect(() => teardown, [teardown]);

  // One request from the doctor: ask the model, run the tools it calls, repeat until it has an answer, then read the answer aloud.
  const turn = useCallback(
    async (current, content) => {
      const before = current.messages.length;
      current.busy = true;
      try {
        current.recognition?.abort(); // do not hear our own voice or a second request while working
      } catch {
        // already stopped
      }
      setStatus("thinking");
      setError(null);
      try {
        current.messages.push({ role: "user", content });
        for (let step = 0; step < MAX_STEPS; step += 1) {
          const { content: blocks } = await askAssistant(token, trimmed(current.messages));
          if (session.current !== current) return;
          current.messages.push({ role: "assistant", content: blocks });
          const calls = blocks.filter((b) => b.type === "tool_use");
          if (!calls.length) {
            const said = blocks.filter((b) => b.type === "text").map((b) => b.text).join(" ").trim();
            if (said) {
              setCaption({ who: "assistant", text: said });
              await speak(said, current);
            }
            return;
          }
          const results = [];
          for (const call of calls) {
            const response = await toolRef.current(call.name, call.input);
            results.push({ type: "tool_result", tool_use_id: call.id, content: JSON.stringify(response) });
          }
          if (session.current !== current) return;
          current.messages.push({ role: "user", content: results });
        }
        current.fail("The assistant took too many steps. Please try again.");
      } catch (err) {
        // forget a half-finished request, so the next one starts from a conversation the server accepts
        current.messages.length = before;
        if (session.current === current) current.fail(err?.message || "The voice assistant could not answer.");
      } finally {
        current.busy = false;
        if (session.current === current) {
          setStatus("listening");
          const next = current.queue.shift();
          if (next) turn(current, next);
          else listen(current);
        }
      }
    },
    [token, speak, listen],
  );

  const start = useCallback(async () => {
    if (session.current) return;
    const current = { messages: [], queue: [], recognition: null, busy: false };
    current.fail = (message) => {
      if (session.current !== current) return;
      setError(message);
    };
    current.submit = (text) => (current.busy ? current.queue.push(text) : turn(current, text));
    session.current = current;
    setError(null);
    setCaption({ who: null, text: "" });
    setStatus("listening");
    const problem = recognitionClass() ? await checkMicrophone() : null;
    if (session.current !== current) return; // stopped while the browser was asking
    if (problem) {
      current.stopListening = true; // typing still works; do not retry a microphone the browser refused
      current.fail(problem);
      return;
    }
    listen(current);
  }, [turn, listen]);

  // The doctor typed a request (always available: speech recognition needs Chrome and an internet connection).
  const send = useCallback((text) => {
    const current = session.current;
    const clean = String(text || "").trim();
    if (!current || !clean) return;
    setCaption({ who: "you", text: clean });
    current.submit(clean);
  }, []);

  // Tells the assistant about something that happened on screen, such as a Save click.
  const notify = useCallback((message) => {
    const current = session.current;
    if (current) current.submit(`(On screen, not said by the doctor) ${message}`);
  }, []);

  return { status, error, caption, start, stop, notify, send, canListen, language, setLanguage, languages: LANGUAGES };
}
