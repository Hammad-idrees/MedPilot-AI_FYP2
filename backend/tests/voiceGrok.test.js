// The Grok voice assistant: conversion to and from xAI's chat format, error mapping, and the key check (fetch is a fake: no real call).
process.env.JWT_SECRET = "test-secret";
process.env.CLIENT_URL = "http://localhost:5173";

const { respond, toChatMessages, toBlocks } = require("../services/voiceGrokService");

const hello = [{ role: "user", content: "who needs me first today?" }];
const reply = (body, status = 200) => jest.fn(async () => ({ ok: status < 400, status, json: async () => body }));
const answer = (message, finish_reason = "stop") => ({ model: "grok", choices: [{ message, finish_reason }], usage: {} });

// Under NODE_ENV=test the service ignores XAI_API_KEY on purpose, so these tests lift that for the duration.
let env;
beforeEach(() => {
  env = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";
  process.env.XAI_API_KEY = "test-key";
});
afterEach(() => {
  process.env.NODE_ENV = env;
  delete process.env.XAI_API_KEY;
  delete process.env.VOICE_GROK_MODEL;
});

describe("toChatMessages / toBlocks", () => {
  test("a full tool round trip becomes OpenAI-style messages", () => {
    const out = toChatMessages([
      ...hello,
      { role: "assistant", content: [{ type: "thinking", thinking: "x", signature: "s" }, { type: "text", text: "Checking." }, { type: "tool_use", id: "t1", name: "check_medication", input: { drug: "ibuprofen" } }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "{\"ok\":true}" }] },
    ]);
    expect(out[0].role).toBe("system");
    expect(out[1]).toEqual({ role: "user", content: "who needs me first today?" });
    expect(out[2]).toEqual({ role: "assistant", content: "Checking.", tool_calls: [{ id: "t1", type: "function", function: { name: "check_medication", arguments: "{\"drug\":\"ibuprofen\"}" } }] });
    expect(out[3]).toEqual({ role: "tool", tool_call_id: "t1", content: "{\"ok\":true}" });
    expect(JSON.stringify(out)).not.toMatch(/thinking/);
  });

  test("tool calls become tool_use blocks; unreadable arguments become {}", () => {
    const blocks = toBlocks({ content: "On it.", tool_calls: [{ id: "a", function: { name: "morning_round", arguments: "{" } }, { id: "b", function: { name: "run_diagnosis", arguments: "{\"symptoms\":\"fever\"}" } }] });
    expect(blocks).toEqual([
      { type: "text", text: "On it." },
      { type: "tool_use", id: "a", name: "morning_round", input: {} },
      { type: "tool_use", id: "b", name: "run_diagnosis", input: { symptoms: "fever" } },
    ]);
  });
});

describe("respond()", () => {
  test("sends the key, the model, the fixed prompt and the seven tools", async () => {
    process.env.VOICE_GROK_MODEL = "grok-test";
    const fetchImpl = reply(answer({ content: "Fine." }));
    const out = await respond(hello, { fetchImpl });
    const [url, init] = fetchImpl.mock.calls[0];
    const body = JSON.parse(init.body);
    expect(url).toBe("https://api.x.ai/v1/chat/completions");
    expect(init.headers.Authorization).toBe("Bearer test-key");
    expect(body.model).toBe("grok-test");
    expect(body.tools.map((t) => t.function.name)).toHaveLength(7);
    expect(body.messages[0].content).toMatch(/never give your own diagnosis/i);
    expect(out).toEqual({ stopReason: "end_turn", content: [{ type: "text", text: "Fine." }] });
  });

  test("a tool call comes back as a tool_use stop", async () => {
    const fetchImpl = reply(answer({ content: null, tool_calls: [{ id: "t1", function: { name: "morning_round", arguments: "{}" } }] }, "tool_calls"));
    const out = await respond(hello, { fetchImpl });
    expect(out.stopReason).toBe("tool_use");
    expect(out.content).toEqual([{ type: "tool_use", id: "t1", name: "morning_round", input: {} }]);
  });

  test("a content filter becomes a short spoken sentence", async () => {
    const out = await respond(hello, { fetchImpl: reply(answer({ content: "" }, "content_filter")) });
    expect(out.content[0].text).toMatch(/clinical judgement/);
  });

  test.each([
    [401, 502, /XAI_API_KEY/],
    [403, 502, /XAI_API_KEY/],
    [429, 503, /busy/],
    [500, 503, /unavailable/],
    [400, 502, /VOICE_GROK_MODEL/],
  ])("HTTP %i maps to %i", async (status, expected, message) => {
    await expect(respond(hello, { fetchImpl: reply({}, status) })).rejects.toMatchObject({ statusCode: expected, message: expect.stringMatching(message) });
  });

  test("a timeout is 504 and a network failure is 503", async () => {
    const timeout = jest.fn(async () => { throw Object.assign(new Error("t"), { name: "TimeoutError" }); });
    await expect(respond(hello, { fetchImpl: timeout })).rejects.toMatchObject({ statusCode: 504 });
    const down = jest.fn(async () => { throw new Error("ECONNREFUSED"); });
    await expect(respond(hello, { fetchImpl: down })).rejects.toMatchObject({ statusCode: 503 });
  });

  test("an empty answer is an error, not silence", async () => {
    await expect(respond(hello, { fetchImpl: reply({ choices: [] }) })).rejects.toMatchObject({ statusCode: 502 });
    await expect(respond(hello, { fetchImpl: reply(answer({ content: "" })) })).rejects.toMatchObject({ statusCode: 502 });
  });

  test("without XAI_API_KEY it is 503 and nothing is sent; bad input is 400 first", async () => {
    delete process.env.XAI_API_KEY;
    const fetchImpl = reply({});
    await expect(respond(hello, { fetchImpl })).rejects.toMatchObject({ statusCode: 503, message: expect.stringMatching(/XAI_API_KEY/) });
    await expect(respond([], { fetchImpl })).rejects.toMatchObject({ statusCode: 400 });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
