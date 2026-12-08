// One Gemini Live session: microphone in, spoken replies out, tool calls handed to `onToolCall`.
import { useCallback, useEffect, useRef, useState } from "react";
import { fetchVoiceToken } from "../services/voiceService";

const toBase64 = (buffer) => btoa(String.fromCharCode(...new Uint8Array(buffer)));

function fromBase64Pcm(data) {
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  const pcm = new Int16Array(bytes.buffer, 0, Math.floor(bytes.length / 2));
  return Float32Array.from(pcm, (v) => v / 0x8000);
}

function startMessage(error) {
  if (error?.name === "NotAllowedError") return "Microphone permission was refused. Allow it in the browser and try again.";
  if (error?.name === "NotFoundError") return "No microphone was found.";
  return error?.message || "Could not start the voice assistant.";
}

export function useVoiceAgent({ token, onToolCall }) {
  const [status, setStatus] = useState("idle"); // idle | connecting | listening | speaking
  const [error, setError] = useState(null);
  const [caption, setCaption] = useState({ who: null, text: "" });
  const live = useRef(null);
  const toolRef = useRef(onToolCall);
  useEffect(() => {
    toolRef.current = onToolCall;
  }, [onToolCall]);

  const teardown = useCallback(() => {
    const current = live.current;
    live.current = null;
    if (!current) return;
    current.stream?.getTracks().forEach((track) => track.stop());
    current.input?.close().catch(() => {});
    current.output?.close().catch(() => {});
    try {
      current.session?.close();
    } catch {
      // already closed
    }
  }, []);

  const stop = useCallback(() => {
    teardown();
    setStatus("idle");
    setCaption({ who: null, text: "" });
  }, [teardown]);

  useEffect(() => teardown, [teardown]);

  const start = useCallback(async () => {
    if (live.current) return;
    const current = { sources: new Set(), playAt: 0 };
    live.current = current;
    const isCurrent = () => live.current === current;
    const fail = (message) => {
      if (!isCurrent()) return;
      teardown();
      setStatus("idle");
      setError(message);
    };
    setError(null);
    setStatus("connecting");

    const hush = () => {
      current.sources.forEach((source) => source.stop());
      current.sources.clear();
      current.playAt = 0;
    };

    const play = (data) => {
      const samples = fromBase64Pcm(data);
      if (!samples.length) return;
      const buffer = current.output.createBuffer(1, samples.length, 24000);
      buffer.copyToChannel(samples, 0);
      const source = current.output.createBufferSource();
      source.buffer = buffer;
      source.connect(current.output.destination);
      current.playAt = Math.max(current.playAt, current.output.currentTime);
      source.start(current.playAt);
      current.playAt += buffer.duration;
      current.sources.add(source);
      setStatus("speaking");
      source.onended = () => {
        current.sources.delete(source);
        if (isCurrent() && !current.sources.size) setStatus("listening");
      };
    };

    const handleTools = async (calls) => {
      const functionResponses = [];
      for (const call of calls) {
        const response = await toolRef.current(call.name, call.args);
        functionResponses.push({ id: call.id, name: call.name, response });
      }
      if (isCurrent()) current.session.sendToolResponse({ functionResponses });
    };

    const onMessage = (message) => {
      if (!isCurrent()) return;
      const content = message.serverContent;
      if (content?.interrupted) hush();
      for (const part of content?.modelTurn?.parts || []) {
        if (part.inlineData?.data) play(part.inlineData.data);
      }
      const pieces = [["you", content?.inputTranscription?.text], ["assistant", content?.outputTranscription?.text]];
      for (const [who, piece] of pieces) {
        if (piece) setCaption((c) => ({ who, text: c.who === who ? c.text + piece : piece }));
      }
      if (message.toolCall?.functionCalls?.length) handleTools(message.toolCall.functionCalls);
    };

    try {
      const [{ token: voiceToken, model, config }, { GoogleGenAI }] = await Promise.all([fetchVoiceToken(token), import("@google/genai")]);
      if (!isCurrent()) return;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      if (!isCurrent()) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      current.stream = stream;
      current.input = new AudioContext({ sampleRate: 16000 });
      current.output = new AudioContext({ sampleRate: 24000 });
      await current.input.audioWorklet.addModule(`${import.meta.env.BASE_URL}voice-capture-worklet.js`);

      const client = new GoogleGenAI({ apiKey: voiceToken, httpOptions: { apiVersion: "v1beta" } });
      const session = await client.live.connect({
        model,
        config,
        callbacks: {
          onmessage: onMessage,
          onerror: () => fail("The voice connection failed."),
          onclose: (event) => fail(event?.reason || "The voice session ended."),
        },
      });
      if (!isCurrent()) {
        session.close();
        return;
      }
      current.session = session;

      const capture = new AudioWorkletNode(current.input, "voice-capture");
      capture.port.onmessage = ({ data }) => {
        if (isCurrent()) session.sendRealtimeInput({ audio: { data: toBase64(data), mimeType: "audio/pcm;rate=16000" } });
      };
      current.input.createMediaStreamSource(current.stream).connect(capture);
      setStatus("listening");
    } catch (err) {
      fail(startMessage(err));
    }
  }, [token, teardown]);

  // Tells the assistant about something that happened on screen, such as a Save click.
  const notify = useCallback((message) => {
    live.current?.session?.sendRealtimeInput({ text: message });
  }, []);

  return { status, error, caption, start, stop, notify };
}
