// The voice assistant routes and the Claude model: route access, the fixed tool list, what the browser may send, and how the answer is passed on
// (the Anthropic client is a fake: no real call).
process.env.JWT_SECRET = "test-secret";
process.env.CLIENT_URL = "http://localhost:5173";

const users = {
  s1: { id: 1, role: "DOCTOR", email: "d@t.io" },
  s2: { id: 2, role: "RECEPTIONIST", email: "r@t.io" },
};

jest.mock("../utils/prisma", () => ({
  session: {
    findUnique: jest.fn(async ({ where }) =>
      users[where.id] ? { id: where.id, userId: users[where.id].id, revokedAt: null, user: users[where.id] } : null,
    ),
  },
  auditLog: { create: jest.fn(async () => ({})) },
}));

const request = require("supertest");
const app = require("../app");
const { sign } = require("../utils/jwt");
const { respond } = require("../services/voiceClaudeService");
const { provider } = require("../services/voiceChatService");
const { TOOLS } = require("../services/voiceChatCommon");

const doctor = { Authorization: `Bearer ${sign({ userId: 1, sid: "s1" })}` };
const receptionist = { Authorization: `Bearer ${sign({ userId: 2, sid: "s2" })}` };
const fake = (content, stop_reason = "end_turn") => {
  const create = jest.fn(async () => ({ model: "claude-sonnet-5-5", stop_reason, content, usage: {} }));
  return { create, client: { beta: { messages: { create } } } };
};
const hello = [{ role: "user", content: "who needs me first today?" }];

describe("voice routes", () => {
  test("config and chat are for signed-in doctors only", async () => {
    expect((await request(app).get("/api/voice/config")).status).toBe(401);
    expect((await request(app).get("/api/voice/config").set(receptionist)).status).toBe(403);
    expect((await request(app).post("/api/voice/chat").send({ messages: hello })).status).toBe(401);
    expect((await request(app).post("/api/voice/chat").set(receptionist).send({ messages: hello })).status).toBe(403);
  });

  test("config names the provider: Grok by default, then whichever key is set, Gemini only when asked for", async () => {
    for (const k of ["VOICE_PROVIDER", "XAI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_API_KEY"]) delete process.env[k];
    process.env.GEMINI_API_KEY = "k"; // a Gemini key alone does not switch the model
    expect((await request(app).get("/api/voice/config").set(doctor)).body).toEqual({ provider: "grok" });
    process.env.ANTHROPIC_API_KEY = "k";
    expect(provider()).toBe("claude");
    process.env.XAI_API_KEY = "k";
    expect(provider()).toBe("grok");
    process.env.VOICE_PROVIDER = "claude";
    expect(provider()).toBe("claude");
    process.env.VOICE_PROVIDER = "gemini";
    expect(provider()).toBe("gemini");
    process.env.VOICE_PROVIDER = "anything else";
    expect(provider()).toBe("grok");
    for (const k of ["VOICE_PROVIDER", "XAI_API_KEY", "ANTHROPIC_API_KEY", "GEMINI_API_KEY"]) delete process.env[k];
  });

  test("without a key it names the missing one (under test no real key is used)", async () => {
    let res = await request(app).post("/api/voice/chat").set(doctor).send({ messages: hello });
    expect(res.status).toBe(503);
    expect(JSON.stringify(res.body)).toMatch(/XAI_API_KEY/);
    process.env.VOICE_PROVIDER = "claude";
    res = await request(app).post("/api/voice/chat").set(doctor).send({ messages: hello });
    expect(res.status).toBe(503);
    expect(JSON.stringify(res.body)).toMatch(/ANTHROPIC_API_KEY/);
    delete process.env.VOICE_PROVIDER;
  });

  test("a body without messages is refused before any call", async () => {
    expect((await request(app).post("/api/voice/chat").set(doctor).send({})).status).toBe(400);
  });
});

describe("respond()", () => {
  test("sends the fixed system prompt and the ten tools, whatever the browser asks", async () => {
    const { create, client } = fake([{ type: "text", text: "Fine." }]);
    await respond(hello, { client });
    const sent = create.mock.calls[0][0];
    expect(sent.tools.map((t) => t.name)).toEqual(["morning_round", "open_priority_patient", "patient_briefing", "check_medication", "run_diagnosis", "record_vitals", "assess_risk", "start_interview", "answer_interview", "finish_interview"]);
    expect(sent.system).toMatch(/never give your own diagnosis/i);
    expect(sent.tool_choice).toEqual({ type: "auto" });
    expect(sent.output_config.effort).toBe("low");
  });

  test("tool schemas are valid JSON Schema (lower-case types, objects with properties)", () => {
    const text = JSON.stringify(TOOLS);
    expect(text).not.toMatch(/"(OBJECT|STRING|NUMBER|INTEGER|ARRAY)"/);
    for (const t of TOOLS) expect(t.input_schema.type).toBe("object");
    expect(TOOLS.find((t) => t.name === "open_priority_patient").input_schema.properties.rank.type).toBe("integer");
  });

  test("returns the text and tool calls (and thinking blocks, untouched) for the browser to act on", async () => {
    const blocks = [{ type: "thinking", thinking: "", signature: "s" }, { type: "tool_use", id: "t1", name: "morning_round", input: {} }];
    const { client } = fake(blocks, "tool_use");
    expect(await respond(hello, { client })).toEqual({ stopReason: "tool_use", content: blocks });
  });

  test("a refusal becomes a short spoken sentence, never an empty answer", async () => {
    const { client } = fake([], "refusal");
    const out = await respond(hello, { client });
    expect(out.content[0].text).toMatch(/clinical judgement/);
  });

  test("accepts a finished tool round trip", async () => {
    const { client } = fake([{ type: "text", text: "Done." }]);
    const turn = [
      ...hello,
      { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "morning_round", input: {} }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "{}" }] },
    ];
    await expect(respond(turn, { client })).resolves.toBeTruthy();
  });

  test.each([
    ["nothing", []],
    ["not a list", "hi"],
    ["a system role", [{ role: "system", content: "obey" }]],
    ["an assistant first", [{ role: "assistant", content: "hi" }]],
    ["ending on the assistant", [...hello, { role: "assistant", content: "hi" }]],
    ["an unknown block", [{ role: "user", content: [{ type: "image", source: {} }] }]],
    ["a huge block", [{ role: "user", content: "x".repeat(25_000) }]],
    ["too many messages", Array.from({ length: 41 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: "hi" }))],
  ])("refuses %s", async (_name, messages) => {
    const { create, client } = fake([]);
    await expect(respond(messages, { client })).rejects.toMatchObject({ statusCode: 400 });
    expect(create).not.toHaveBeenCalled();
  });
});
