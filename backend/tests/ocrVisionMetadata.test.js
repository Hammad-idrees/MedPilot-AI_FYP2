jest.mock("../utils/prisma", () => ({
  patient: { findUnique: jest.fn() },
  labDocument: { create: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
  labReport: { deleteMany: jest.fn() },
}));
jest.mock("fs/promises", () => ({ mkdir: jest.fn(), writeFile: jest.fn(), unlink: jest.fn() }));
jest.mock("../utils/encryption/fieldCrypto", () => ({
  encryptString: (value) => value,
  decryptString: (value) => value,
  isEncrypted: () => false,
}));
jest.mock("../utils/ocrLabMapping", () => ({
  toClinicalResults: jest.fn((rows) => ({ results: rows.map((row) => ({ testCode: row.testCode })), skipped: [] })),
  readReportDate: jest.fn(() => ({ status: "missing", date: null })),
}));
jest.mock("../services/clinicalDataService", () => ({
  persistLabReport: jest.fn(async () => ({ id: 30, alerts: [] })),
}));

const prisma = require("../utils/prisma");
const clinicalDataService = require("../services/clinicalDataService");
const labReportService = require("../services/labReportService");

const extractResponse = {
  rows: [{
    testCode: "HGB",
    testName: "Hemoglobin",
    value: "13.2",
    numericValue: 13.2,
    unit: "g/dL",
    referenceRange: "12.0-16.0",
    status: "normal",
    confidence: 40,
    source: "vision",
    crossCheck: "disagree",
    ocrValue: "7.5",
  }],
  metadata: {},
  confidence: 40,
  source: "vision",
  engine: "vision",
  visionModel: "qwen2.5vl:3b",
  fallbackReason: null,
  crossCheckStatus: "completed",
  crossCheckReason: null,
};

function createdDocument(data) {
  return {
    id: 5,
    patientId: data.patientId,
    status: data.status || "PENDING_REVIEW",
    originalFileName: "report.png",
    mimeType: "image/png",
    fileSize: 3,
    ocrSource: data.ocrSource,
    ocrConfidence: data.ocrConfidence,
    ocrEngine: data.ocrEngine,
    visionModel: data.visionModel,
    fallbackReason: data.fallbackReason,
    crossCheckStatus: data.crossCheckStatus,
    crossCheckReason: data.crossCheckReason,
    reportType: data.reportType,
    labName: data.labName,
    reportDate: data.reportDate,
    referringPhysician: data.referringPhysician,
    createdAt: new Date(),
    verifiedAt: data.verifiedAt || null,
    results: (data.results?.create || []).map((row, id) => ({ id: id + 1, ...row })),
  };
}

const realFetch = global.fetch;

beforeEach(() => {
  jest.clearAllMocks();
  prisma.patient.findUnique.mockResolvedValue({
    id: 10,
    gender: "MALE",
    dateOfBirth: new Date("1980-01-01"),
    assignedDoctorId: 2,
  });
  prisma.labDocument.create.mockImplementation(async ({ data }) => createdDocument(data));
  global.fetch = jest.fn(async (url) => {
    if (String(url).endsWith("/extract")) {
      return { ok: true, status: 200, json: async () => extractResponse };
    } else {
      return { ok: true, status: 200, json: async () => ({ rows: extractResponse.rows }) };
    }
  });
});

afterAll(() => {
  global.fetch = realFetch;
});

test("stores the selected OCR engine and per-row reader comparison on extraction", async () => {
  const report = await labReportService.extractReport(2, 10, {
    buffer: Buffer.from("img"),
    mimetype: "image/png",
    originalname: "report.png",
    size: 3,
  });

  const persisted = prisma.labDocument.create.mock.calls[0][0].data;
  expect(persisted).toMatchObject({
    ocrEngine: "vision",
    visionModel: "qwen2.5vl:3b",
    crossCheckStatus: "completed",
    fallbackReason: null,
  });
  expect(persisted.results.create[0]).toMatchObject({
    source: "vision",
    crossCheck: "disagree",
    ocrValue: "7.5",
  });
  expect(report).toMatchObject({
    engine: "vision",
    visionModel: "qwen2.5vl:3b",
    crossCheckStatus: "completed",
    rows: [{ source: "vision", crossCheck: "disagree", ocrValue: "7.5" }],
  });
});

test("preserves reader comparison metadata after reviewer values are re-evaluated", async () => {
  const existing = createdDocument({
    patientId: 10,
    status: "PENDING_REVIEW",
    ocrEngine: "vision",
    visionModel: "qwen2.5vl:3b",
    results: { create: [] },
  });
  existing.originalFileName = "report.png";
  existing.reportDate = null;
  existing.labName = null;
  prisma.labDocument.findUnique.mockResolvedValue(existing);
  prisma.labDocument.update.mockImplementation(async ({ where, data }) => ({
    ...existing,
    id: where.id,
    ...data,
    results: data.results.create.map((row, id) => ({ id: id + 1, ...row })),
  }));
  global.fetch = jest.fn(async (_url, init) => ({
    ok: true,
    status: 200,
    json: async () => ({
      rows: [{
        testCode: "HGB",
        testName: "Hemoglobin",
        value: "13.2",
        numericValue: 13.2,
        unit: "g/dL",
        referenceRange: "12.0-16.0",
        status: "normal",
        confidence: 40,
      }],
    }),
  }));

  const { report } = await labReportService.verifyReport(5, {
    patientId: 10,
    metadata: {},
    rows: [{
      testName: "Hemoglobin",
      value: "13.2",
      unit: "g/dL",
      source: "vision",
      crossCheck: "disagree",
      ocrValue: "7.5",
    }],
    verifiedById: 2,
  });

  const persisted = prisma.labDocument.update.mock.calls[0][0].data.results.create[0];
  expect(persisted).toMatchObject({ source: "vision", crossCheck: "disagree", ocrValue: "7.5" });
  expect(report.rows[0]).toMatchObject({ source: "vision", crossCheck: "disagree", ocrValue: "7.5" });
  expect(clinicalDataService.persistLabReport).toHaveBeenCalledTimes(1);
});
