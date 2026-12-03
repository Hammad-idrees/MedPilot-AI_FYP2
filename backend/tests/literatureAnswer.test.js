// The literature answer: engine retrieval + extractive answer, Claude's summary, and sentence verification.
// A fake engine (fetch) and a fake Claude client: nothing reaches the model service or the paid API.
const { answerQuestion, buildSourcesText, sanitizeEngineAnswer, scrubQuestion } = require("../services/literatureAnswerService");

const SOURCES = [
  {
    n: 1, title: "Acute Otitis Media", url: "https://www.ncbi.nlm.nih.gov/books/n/statpearls/article-1/", year: 2025, origin: "library",
    source: "statpearls", authors: "A Khan", journal: null, licence: "CC BY-NC-ND 4.0", grade: "relevant",
    passages: [{ id: "statpearls:article-1#4", section: "Treatment / Management", text: "The antibiotic of choice is high-dose amoxicillin orally for 10 days." }],
  },
  {
    n: 2, title: "Azithromycin in AOM", url: "https://pubmed.ncbi.nlm.nih.gov/900/", year: 2024, origin: "pubmed",
    source: "pubmed", authors: null, journal: "Lancet", licence: null, grade: "relevant",
    passages: [{ id: "pubmed:900#0", section: "Abstract", text: "A single dose of azithromycin 10 mg/kg is an option in penicillin allergy." }],
  },
];

function engineAnswer(overrides = {}) {
  return {
    query: "amoxicillin dose otitis media",
    status: "answered",
    mode: "extractive",
    message: null,
    summary: [{ text: "The antibiotic of choice is high-dose amoxicillin orally for 10 days.", citations: [1], verification: { status: "quoted", detail: "Quoted." } }],
    sources: SOURCES,
    retrieval: { action: "correct", reason: "The library answers the question.", recentEvidenceRequested: false, pubmed: { used: false, searches: [] }, timing: { totalMs: 5000 } },
    disclaimer: "Literature summary for a clinician.",
    ...overrides,
  };
}

/** A fake engine: /rag/answer returns `answer`, /rag/verify returns `verdicts` (or fails). Records every call. */
function fakeEngine({ answer = engineAnswer(), verdicts, verifyStatus = 200 } = {}) {
  const calls = [];
  const fetchImpl = jest.fn(async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ path: new URL(url).pathname, body, headers: init.headers });
    if (url.endsWith("/rag/answer")) return { ok: true, status: 200, json: async () => answer };
    if (verifyStatus !== 200) return { ok: false, status: verifyStatus, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => ({ verdicts: verdicts || body.claims.map(() => ({ status: "supported", detail: "Supported by source [1].", entailment: 0.98 })) }) };
  });
  return { fetchImpl, calls };
}

function fakeClaude(reply, { fail } = {}) {
  const calls = [];
  return {
    calls,
    beta: {
      messages: {
        create: jest.fn(async (params) => {
          calls.push(params);
          if (fail) throw fail;
          return { model: "claude-sonnet-5-5", stop_reason: "end_turn", usage: {}, content: [{ type: "text", text: JSON.stringify(reply) }] };
        }),
      },
    },
  };
}

const CLAUDE_REPLY = {
  insufficient: false,
  sentences: [
    { text: "High-dose oral amoxicillin for 10 days is the antibiotic of choice [1].", citations: [1] },
    { text: "In penicillin allergy, a single dose of azithromycin 10 mg/kg is an option.", citations: [2] },
  ],
  notCovered: "",
};

beforeEach(() => {
  process.env.RISK_ENGINE_URL = "http://engine.test";
  process.env.RISK_ENGINE_API_KEY = "engine-secret";
});
afterEach(() => {
  delete process.env.RISK_ENGINE_URL;
  delete process.env.RISK_ENGINE_API_KEY;
});

test("Claude's summary is verified and shown when every sentence is supported", async () => {
  const engine = fakeEngine();
  const client = fakeClaude(CLAUDE_REPLY);
  const out = await answerQuestion("What is the amoxicillin dose for otitis media?", { client, fetchImpl: engine.fetchImpl });

  expect(out.mode).toBe("generated");
  expect(out.summary.map((s) => s.citations)).toEqual([[1], [2]]);
  expect(out.summary[0].text).toBe("High-dose oral amoxicillin for 10 days is the antibiotic of choice."); // marker stripped
  expect(out.summary.every((s) => s.verification.status === "supported")).toBe(true);
  expect(out.quotedSummary).toHaveLength(1);
  expect(out.aiSummary).toMatchObject({ used: true, model: "claude-sonnet-5-5" });

  expect(engine.calls.map((c) => c.path)).toEqual(["/rag/answer", "/rag/verify"]);
  expect(engine.calls[0].headers["X-Engine-Key"]).toBe("engine-secret");
  const verify = engine.calls[1].body;
  expect(verify.claims).toHaveLength(2);
  expect(verify.sources[1]).toEqual({ n: 2, passages: [{ id: "pubmed:900#0", text: SOURCES[1].passages[0].text }] });
});

test("Claude sees the question and the numbered sources only", async () => {
  const client = fakeClaude(CLAUDE_REPLY);
  await answerQuestion("Amoxicillin dose for otitis media? MRN 4471923, seen 12/03/2026", { client, fetchImpl: fakeEngine().fetchImpl });
  const params = client.calls[0];
  const text = params.messages[0].content;
  expect(text).toMatch(/\[1\] Acute Otitis Media \(StatPearls, 2025\)/);
  expect(text).toMatch(/\[2\] Azithromycin in AOM \(PubMed, Lancet, 2024\)/);
  expect(text).toMatch(/high-dose amoxicillin orally for 10 days/);
  expect(text).not.toMatch(/4471923|12\/03\/2026/);
  expect(params.system).toMatch(/Never write a number that is not in a cited source/);
  expect(params.output_config.format.schema.required).toEqual(["insufficient", "sentences", "notCovered"]);
});

test("unsupported sentences are removed and listed with the reason", async () => {
  const verdicts = [
    { status: "supported", detail: "Supported by source [1].", entailment: 0.99 },
    { status: "unsupported", detail: "Not in the cited source: 30.", entailment: 0.01, missingNumbers: ["30"] },
  ];
  const out = await answerQuestion("Amoxicillin dose for otitis media?", { client: fakeClaude(CLAUDE_REPLY), fetchImpl: fakeEngine({ verdicts }).fetchImpl });
  expect(out.mode).toBe("generated");
  expect(out.summary).toHaveLength(1);
  expect(out.removedSentences).toHaveLength(1);
  expect(out.removedSentences[0].verification).toMatchObject({ status: "unsupported", missingNumbers: ["30"] });
  expect(out.aiSummary.note).toMatch(/1 sentence\(s\) removed/);
});

test("when no generated sentence is supported, the quoted summary is shown instead", async () => {
  const verdicts = [{ status: "unsupported", detail: "x" }, { status: "contradicted", detail: "y" }];
  const out = await answerQuestion("Amoxicillin dose for otitis media?", { client: fakeClaude(CLAUDE_REPLY), fetchImpl: fakeEngine({ verdicts }).fetchImpl });
  expect(out.mode).toBe("extractive");
  expect(out.summary[0].verification.status).toBe("quoted");
  expect(out.removedSentences).toHaveLength(2);
  expect(out.aiSummary.used).toBe(false);
});

test("an unverifiable summary is never shown", async () => {
  const out = await answerQuestion("Amoxicillin dose for otitis media?", { client: fakeClaude(CLAUDE_REPLY), fetchImpl: fakeEngine({ verifyStatus: 500 }).fetchImpl });
  expect(out.mode).toBe("extractive");
  expect(out.aiSummary.note).toMatch(/could not be verified/);
});

test("nothing is sent to Claude when the sources do not answer the question", async () => {
  const client = fakeClaude(CLAUDE_REPLY);
  const answer = engineAnswer({ status: "declined", summary: [], message: "The literature found does not answer this question." });
  const out = await answerQuestion("What is the capital of France?", { client, fetchImpl: fakeEngine({ answer }).fetchImpl });
  expect(out.status).toBe("declined");
  expect(client.calls).toHaveLength(0);
});

test("without an API key the quoted summary is returned (the real key is never used under test)", async () => {
  const engine = fakeEngine();
  const out = await answerQuestion("Amoxicillin dose for otitis media?", { fetchImpl: engine.fetchImpl });
  expect(out.mode).toBe("extractive");
  expect(out.aiSummary.note).toMatch(/ANTHROPIC_API_KEY is not set/);
  expect(engine.calls.map((c) => c.path)).toEqual(["/rag/answer"]);
});

test("a Claude failure or an 'insufficient' reply falls back to the quoted summary", async () => {
  const failing = fakeClaude(null, { fail: new Error("socket hang up") });
  const out = await answerQuestion("Amoxicillin dose for otitis media?", { client: failing, fetchImpl: fakeEngine().fetchImpl });
  expect(out.mode).toBe("extractive");
  expect(out.aiSummary.note).toMatch(/AI summary failed/);

  const insufficient = fakeClaude({ insufficient: true, sentences: [], notCovered: "Dosing is not covered." });
  const out2 = await answerQuestion("Amoxicillin dose for otitis media?", { client: insufficient, fetchImpl: fakeEngine().fetchImpl });
  expect(out2.mode).toBe("extractive");
});

test("citations to sources that do not exist are dropped before verification", async () => {
  const engine = fakeEngine();
  const reply = { insufficient: false, sentences: [{ text: "Amoxicillin for 10 days.", citations: [1, 7] }], notCovered: "" };
  await answerQuestion("Amoxicillin dose for otitis media?", { client: fakeClaude(reply), fetchImpl: engine.fetchImpl });
  expect(engine.calls[1].body.claims[0].citations).toEqual([1]);
});

test("questions are validated and a missing engine is reported", async () => {
  await expect(answerQuestion("ab", { fetchImpl: fakeEngine().fetchImpl })).rejects.toMatchObject({ statusCode: 400 });
  delete process.env.RISK_ENGINE_URL;
  await expect(answerQuestion("Amoxicillin dose?", { fetchImpl: fakeEngine().fetchImpl })).rejects.toMatchObject({ statusCode: 503 });
});

test("the engine's answer is copied field by field", () => {
  const dirty = engineAnswer({ sources: [{ ...SOURCES[0], url: "javascript:alert(1)", extra: "dropped" }], status: "weird" });
  const clean = sanitizeEngineAnswer(dirty);
  expect(clean.status).toBe("declined");
  expect(clean.sources[0].url).toBeNull();
  expect(clean.sources[0]).not.toHaveProperty("extra");
  expect(() => sanitizeEngineAnswer({})).toThrow();
});

test("identifiers are scrubbed from the question and sources are labelled for Claude", () => {
  expect(scrubQuestion("dose? mail a@b.com, MRN 1234567, on 3/12/2026")).toBe("dose? mail MRN , on");
  expect(buildSourcesText("q", SOURCES)).toMatch(/\(Treatment \/ Management\) The antibiotic of choice/);
});
