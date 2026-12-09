import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { useChatVoiceAgent } from "./hooks/useChatVoiceAgent";
import { askAssistant } from "./services/voiceService";

vi.mock("./services/voiceService", () => ({ askAssistant: vi.fn() }));

const text = (t) => ({ content: [{ type: "text", text: t }], stopReason: "end_turn" });
const toolCall = (name, input = {}) => ({ content: [{ type: "tool_use", id: "t1", name, input }], stopReason: "tool_use" });

async function started(onToolCall = vi.fn(async () => ({ ok: true }))) {
  const hook = renderHook(() => useChatVoiceAgent({ token: "tok", onToolCall }));
  await act(async () => hook.result.current.start());
  return { hook, onToolCall };
}

beforeEach(() => vi.clearAllMocks());

describe("Chat (Grok or Claude) voice agent", () => {
  test("a typed request runs the tool the model asks for, sends the result back and shows the answer", async () => {
    askAssistant.mockResolvedValueOnce(toolCall("morning_round")).mockResolvedValueOnce(text("Mr Khan first."));
    const { hook, onToolCall } = await started();
    expect(hook.result.current.status).toBe("listening");

    await act(async () => hook.result.current.send("who needs me first?"));
    await waitFor(() => expect(hook.result.current.caption).toEqual({ who: "assistant", text: "Mr Khan first." }));

    expect(onToolCall).toHaveBeenCalledWith("morning_round", {});
    const second = askAssistant.mock.calls[1][1];
    expect(second.map((m) => m.role)).toEqual(["user", "assistant", "user"]);
    expect(second[2].content[0]).toEqual({ type: "tool_result", tool_use_id: "t1", content: JSON.stringify({ ok: true }) });
    await waitFor(() => expect(hook.result.current.status).toBe("listening"));
  });

  test("a failed request shows the reason and the next request starts from a clean conversation", async () => {
    askAssistant.mockRejectedValueOnce(new Error("The voice assistant is busy")).mockResolvedValueOnce(text("Hello."));
    const { hook } = await started();
    await act(async () => hook.result.current.send("hello"));
    await waitFor(() => expect(hook.result.current.error).toBe("The voice assistant is busy"));

    await act(async () => hook.result.current.send("again"));
    await waitFor(() => expect(hook.result.current.caption.text).toBe("Hello."));
    expect(askAssistant.mock.calls[1][1]).toEqual([{ role: "user", content: "again" }]); // the failed request left nothing behind
    expect(hook.result.current.error).toBeNull();
  });

  test("a request typed while the assistant is busy is answered afterwards, in order", async () => {
    let release;
    askAssistant.mockImplementationOnce(() => new Promise((r) => (release = () => r(text("First.")))));
    askAssistant.mockResolvedValueOnce(text("Second."));
    const { hook } = await started();
    await act(async () => hook.result.current.send("one"));
    await act(async () => hook.result.current.send("two"));
    expect(askAssistant).toHaveBeenCalledTimes(1);
    await act(async () => release());
    await waitFor(() => expect(hook.result.current.caption.text).toBe("Second."));
    expect(askAssistant.mock.calls[1][1].at(-1)).toEqual({ role: "user", content: "two" });
  });

  test("a screen event such as Save is passed to the assistant as an on-screen note, not as the doctor's words", async () => {
    askAssistant.mockResolvedValue(text("Saved."));
    const { hook } = await started();
    await act(async () => hook.result.current.notify("The doctor pressed Save and the vital signs were saved."));
    await waitFor(() => expect(askAssistant).toHaveBeenCalled());
    expect(askAssistant.mock.calls[0][1][0].content).toMatch(/^\(On screen, not said by the doctor\).*pressed Save/);
  });

  test("a tool loop that never ends is stopped", async () => {
    askAssistant.mockResolvedValue(toolCall("morning_round"));
    const { hook } = await started();
    await act(async () => hook.result.current.send("loop"));
    await waitFor(() => expect(hook.result.current.error).toMatch(/too many steps/));
    expect(askAssistant).toHaveBeenCalledTimes(6);
  });

  test("nothing is sent before a session is started, or for an empty request", async () => {
    const hook = renderHook(() => useChatVoiceAgent({ token: "tok", onToolCall: vi.fn() }));
    await act(async () => hook.result.current.send("hello"));
    await act(async () => hook.result.current.start());
    await act(async () => hook.result.current.send("   "));
    expect(askAssistant).not.toHaveBeenCalled();
    expect(hook.result.current.canListen).toBe(false); // jsdom has no speech recognition: typing still works
  });
});
