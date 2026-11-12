// The optional AI reader for scanned lab reports. A fake Claude client and a fake OCR service: nothing reaches
// the paid API, the OCR engine or a real database.
const { compareReadings } = require("../utils/ocrCompare");

const row = (testCode, value, extra = {}) => ({
  testCode,
  testName: testCode,
  value: String(value),
  numericValue: Number.isFinite(Number(value)) ? Number(value) : null,
  confidence: 80,
  ...extra,
});

describe("comparing the OCR reading with the AI reading", () => {
  test("agreement raises confidence, a difference keeps the OCR value and shows the AI's", () => {
    const { rows, counts, summary } = compareReadings([row("HB", 13.2), row("WBC", 0.001), row("PLT", 250)], [row("HB", "13.2"), row("WBC", 7.5)]);
    expect(rows.map((r) => [r.testCode, r.value, r.aiCheck, r.aiValue, r.confidence])).toEqual([
      ["HB", "13.2", "agree", null, 95],
      ["WBC", "0.001", "disagree", "7.5", 40],
      ["PLT", "250", "unchecked", null, 80],
    ]);
    expect(counts).toEqual({ agree: 1, disagree: 1, unchecked: 1, aiOnly: 0, renamed: 0 });
    expect(summary).toBe("AI agreed with 1 of 2 values; 1 differ; 1 not seen by AI.");
  });

  test("a test only the AI found is added as a row to check, at low confidence", () => {
    const { rows } = compareReadings([row("HB", 13.2)], [row("HB", 13.2), row(null, "Positive", { testName: "Dengue NS1 antigen" })]);
    expect(rows[1]).toMatchObject({ testName: "Dengue NS1 antigen", value: "Positive", source: "ai", aiCheck: "ai_only", confidence: 50 });
  });

  // from the demo images: OCR garbled the names, the AI read them cleanly
  test("a garbled OCR name is paired with the AI's reading of the same test, never shown twice", () => {
    const { rows, counts, summary } = compareReadings(
      [row(null, 96, { testName: "ASTSGOT)" }), row(null, "Negative", { testName: "Dengue NS1 Antigen Postive" })],
      [row("AST", 96, { testName: "AST (SGOT)" }), row(null, "Positive", { testName: "Dengue NS1 Antigen" })],
    );
    expect(rows.map((r) => [r.testName, r.value, r.aiCheck, r.aiValue, r.renamedFrom ?? null])).toEqual([
      ["AST (SGOT)", "96", "agree", null, "ASTSGOT)"],
      ["Dengue NS1 Antigen Postive", "Negative", "disagree", "Positive", null],
    ]);
    expect(counts).toMatchObject({ aiOnly: 0, unchecked: 0, renamed: 1 });
    expect(summary).toBe("AI agreed with 1 of 2 values; 1 differ; 1 test name corrected.");
  });

  test("a recognised test is never paired with a different recognised test", () => {
    const { rows } = compareReadings([row("ALT", 88)], [row("AST", 88)]);
    expect(rows.map((r) => [r.testCode, r.aiCheck])).toEqual([
      ["ALT", "unchecked"],
      ["AST", "ai_only"],
    ]);
  });

  test("numbers agree within rounding; words agree regardless of case", () => {
    expect(compareReadings([row("HB", 13.2)], [row("HB", 13.21)]).counts.agree).toBe(1);
    expect(compareReadings([row("HB", 13.2)], [row("HB", 13.8)]).counts.disagree).toBe(1);
    expect(compareReadings([row(null, "Negative", { testName: "HBsAg" })], [row(null, "negative", { testName: "HBsAg" })]).counts.agree).toBe(1);
    // a word is never "the same" as a different word because neither is a number
    expect(compareReadings([row(null, "Negative", { testName: "HBsAg" })], [row(null, "Positive", { testName: "HBsAg" })]).counts.disagree).toBe(1);
  });
});

describe("the AI reader", () => {
  const { readWithAi } = require("../services/ocrAiService");
  const fakeClient = (answer) => {
    const calls = [];
    return {
      calls,
      beta: {
        messages: {
          create: jest.fn(async (params) => {
            calls.push(params);
            return { model: "claude-sonnet-5-5", stop_reason: "end_turn", usage: {}, content: [{ type: "text", text: JSON.stringify(answer) }] };
          }),
        },
      },
    };
  };
  const answer = {
    rows: [
      { testName: "Haemoglobin", value: "13.2", unit: "g/dL", referenceRange: "13.0-17.0" },
      { testName: "WBC", value: "7.5 x10^3", unit: "", referenceRange: "" },
      { testName: "NS1", value: "Positive", unit: "", referenceRange: "" },
      { testName: "", value: "1", unit: "", referenceRange: "" },
    ],
    notes: "Row 3 partly faded.",
  };

  test("vision mode sends only the redacted page images the OCR service released", async () => {
    const client = fakeClient(answer);
    await readWithAi({ mode: "vision", aiInput: { found: true, pages: [{ mediaType: "image/jpeg", data: "AAAA" }] }, client });
    const content = client.calls[0].messages[0].content;
    expect(content[0]).toEqual({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: "AAAA" } });
    expect(client.calls[0].system).toMatch(/patient details have been blacked out/);
  });

  test("text mode sends only the redacted table text, and no image", async () => {
    const client = fakeClient(answer);
    await readWithAi({ mode: "text", aiInput: { found: true, text: "Hemoglobin 13.2 g/dL\nWBC 7.5" }, client });
    expect(client.calls[0].messages[0].content).toBe("OCR lines from the results table:\nHemoglobin 13.2 g/dL\nWBC 7.5");
    expect(client.calls[0].system).toMatch(/OCR makes predictable mistakes/);
  });

  test("garbled values and nameless rows are dropped; words like Positive are kept", async () => {
    const { rows, notes } = await readWithAi({ mode: "text", aiInput: { found: true, text: "x" }, client: fakeClient(answer) });
    expect(rows.map((r) => [r.testName, r.value])).toEqual([
      ["Haemoglobin", "13.2"],
      ["NS1", "Positive"],
    ]);
    expect(notes).toBe("Row 3 partly faded.");
  });
});

describe("scanning with and without the AI reader", () => {
  jest.resetModules();
  const created = [];
  jest.doMock("../utils/prisma", () => ({
    patient: { findUnique: jest.fn(async () => ({ id: 5, gender: "MALE", dateOfBirth: new Date("1980-01-01"), assignedDoctorId: 2 })) },
    labDocument: {
      create: jest.fn(async ({ data }) => {
        created.push(data);
        return { id: 1, ...data, status: "PENDING_REVIEW", results: data.results.create.map((r, i) => ({ id: i + 1, ...r })) };
      }),
    },
  }));
  jest.doMock("fs/promises", () => ({ ...jest.requireActual("fs/promises"), mkdir: jest.fn(async () => {}), writeFile: jest.fn(async () => {}) }));
  jest.doMock("../utils/encryption/fieldCrypto", () => ({ encryptString: (s) => s, decryptString: (s) => s, isEncrypted: () => false }));
  const readWithAi = jest.fn();
  let available = true;
  jest.doMock("../services/ocrAiService", () => ({ readWithAi, ocrAiAvailable: () => available, MODES: ["text", "vision"] }));
  const service = require("../services/labReportService");

  const ocrRows = [
    { testCode: "HB", testName: "Hemoglobin", value: "13.2", numericValue: 13.2, unit: "g/dL", status: "normal", confidence: 90 },
    { testCode: "WBC", testName: "WBC Count", value: "0.001", numericValue: 0.001, unit: "10^3/uL", status: "low", confidence: 60 },
  ];
  const file = { buffer: Buffer.from("img"), mimetype: "image/jpeg", originalname: "cbc.jpg", size: 3 };
  let sent;
  const realFetch = global.fetch;
  beforeEach(() => {
    created.length = 0;
    sent = [];
    readWithAi.mockReset();
    available = true;
    global.fetch = jest.fn(async (url, init) => {
      sent.push({ url: String(url), init });
      if (String(url).endsWith("/extract")) {
        const ai = init.body.get("ai");
        return { ok: true, status: 200, json: async () => ({ rows: ocrRows, metadata: {}, confidence: 75, source: "ocr", ...(ai ? { aiInput: { mode: ai, found: true, text: "Hemoglobin 13.2", pages: [] } } : {}) }) };
      }
      const { rows } = JSON.parse(init.body);
      return { ok: true, status: 200, json: async () => ({ rows: rows.map((r) => ({ ...r, testCode: r.testName === "Hemoglobin" ? "HB" : "WBC", numericValue: Number(r.value) })) }) };
    });
  });
  afterAll(() => {
    global.fetch = realFetch;
  });

  test("off by default: nothing is sent to the AI and the OCR rows are saved as read", async () => {
    const report = await service.extractReport(1, 5, file);
    expect(readWithAi).not.toHaveBeenCalled();
    expect(sent[0].init.body.get("ai")).toBeNull();
    expect(report.ai).toBeNull();
    expect(report.rows.map((r) => r.aiCheck)).toEqual([null, null]);
  });

  test("with the AI reader: the readings are compared and the result is saved with the scan", async () => {
    readWithAi.mockResolvedValue({ rows: [{ testName: "Hemoglobin", value: "13.2" }, { testName: "WBC", value: "7.5" }], notes: "", model: "claude-sonnet-5-5" });
    const report = await service.extractReport(1, 5, file, { aiMode: "vision" });
    expect(sent[0].init.body.get("ai")).toBe("vision");
    expect(readWithAi).toHaveBeenCalledWith({ mode: "vision", aiInput: expect.objectContaining({ found: true }) });
    expect(report.ai).toEqual({ mode: "vision", model: "claude-sonnet-5-5", summary: "AI agreed with 1 of 2 values; 1 differ." });
    expect(report.rows.map((r) => [r.testCode, r.aiCheck, r.aiValue])).toEqual([
      ["HB", "agree", null],
      ["WBC", "disagree", "7.5"],
    ]);
  });

  test("if the AI fails the scan still succeeds, with the OCR rows and a note", async () => {
    readWithAi.mockRejectedValue(new Error("The Claude report reader is busy."));
    const report = await service.extractReport(1, 5, file, { aiMode: "text" });
    expect(report.rows).toHaveLength(2);
    expect(report.ai.summary).toBe("AI reader not used: The Claude report reader is busy.");
  });

  test("the AI cannot be chosen when it is switched off", async () => {
    available = false;
    await expect(service.extractReport(1, 5, file, { aiMode: "vision" })).rejects.toThrow(/not available on this server/);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
