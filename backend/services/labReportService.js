const crypto = require("crypto");
const fs = require("fs/promises");
const path = require("path");
const prisma = require("../utils/prisma");
const logger = require("../utils/logger");
const { AppError, ValidationError } = require("../utils/errors");
const clinicalDataService = require("./clinicalDataService");
const { toClinicalResults, readReportDate } = require("../utils/ocrLabMapping");
const { encryptString, decryptString, isEncrypted } = require("../utils/encryption/fieldCrypto");
const { compareReadings } = require("../utils/ocrCompare");
const ocrAiService = require("./ocrAiService");

const UPLOAD_DIR = path.join(__dirname, "..", "uploads", "lab-reports");
const EXTENSIONS = {
  "application/pdf": ".pdf",
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};
const FILE_CONTEXT = "LabDocument.file";

// The scan itself is patient data (it prints the name, CNIC and phone), so it is stored encrypted like the text columns:
// the file holds the same enc: string a column would, wrapping the file's base64. A scan stored before this existed is
// plain bytes and is still served as they are.
async function writeStoredFile(storedFileName, buffer) {
  await fs.mkdir(UPLOAD_DIR, { recursive: true });
  await fs.writeFile(path.join(UPLOAD_DIR, storedFileName), encryptString(buffer.toString("base64"), FILE_CONTEXT));
}

async function readStoredFile(storedFileName) {
  const bytes = await fs.readFile(path.join(UPLOAD_DIR, path.basename(storedFileName)));
  const head = bytes.subarray(0, 4).toString("utf8");
  if (head !== "enc:") return bytes;
  const text = bytes.toString("utf8");
  return isEncrypted(text) ? Buffer.from(decryptString(text, FILE_CONTEXT), "base64") : bytes;
}

// Verifying one document twice at once (a double click) would otherwise leave two clinical reports and double the trend points.
// Requests for the same document run one after another. This is per API process; several instances would need a row lock.
const verifyTails = new Map();
async function serialised(key, task) {
  const previous = verifyTails.get(key) ?? Promise.resolve();
  const current = previous.then(task);
  const tail = current.catch(() => {});
  verifyTails.set(key, tail);
  try {
    return await current;
  } finally {
    if (verifyTails.get(key) === tail) verifyTails.delete(key);
  }
}

const FLAGS = { normal: "NORMAL", low: "LOW", high: "HIGH", unknown: "UNKNOWN" };

function ocrBaseUrl() {
  return (process.env.OCR_SERVICE_URL || "http://localhost:8002").replace(/\/$/, "");
}

// Shared secret the OCR service expects (its OCR_API_KEY). Read per call and never logged or returned.
function ocrKeyHeader() {
  return process.env.OCR_SERVICE_API_KEY ? { "X-OCR-Key": process.env.OCR_SERVICE_API_KEY } : {};
}

function ocrTimeoutMs() {
  const n = Number(process.env.OCR_TIMEOUT_MS);
  return Number.isFinite(n) && n > 0 ? n : 180_000;
}

async function callOcr(endpoint, init) {
  const url = `${ocrBaseUrl()}${endpoint}`;
  let response;
  try {
    response = await fetch(url, { ...init, headers: { ...init.headers, ...ocrKeyHeader() }, signal: AbortSignal.timeout(ocrTimeoutMs()) });
  } catch (error) {
    if (error?.name === "TimeoutError" || error?.name === "AbortError") {
      throw new AppError("OCR service timed out while reading the report. Try a smaller or clearer file.", 504);
    }
    // The address stays in the server log: staff only need to know whom to ask, not where the service lives.
    logger.warn("ocr: service not reachable", { url, message: error?.message });
    throw new AppError("The OCR service is not available right now. Ask your administrator to start it, then try again.", 502);
  }

  const data = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401) {
      logger.error("ocr: the service refused this server's key (check OCR_SERVICE_API_KEY and OCR_API_KEY)", { url });
      throw new AppError("The OCR service is not set up correctly. Ask your administrator to check its configuration.", 502);
    }
    const detail = typeof data?.detail === "string" ? data.detail : `OCR service returned ${response.status}`;
    if (response.status === 400 || response.status === 413) throw new ValidationError(detail);
    logger.warn("ocr: upstream error", { url, status: response.status, data });
    throw new AppError(`OCR failed: ${detail}`, 502);
  }
  return data;
}

function finiteOrNull(n) {
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

function toResultData(row, index, patientId) {
  return {
    patientId,
    testCode: row.testCode || null,
    testName: String(row.testName || "").trim().slice(0, 120),
    valueText: String(row.value ?? "").trim().slice(0, 60),
    value: finiteOrNull(row.numericValue),
    unit: row.unit ? String(row.unit).slice(0, 40) : null,
    referenceRange: row.referenceRange ? String(row.referenceRange).slice(0, 60) : null,
    refLow: finiteOrNull(row.refLow),
    refHigh: finiteOrNull(row.refHigh),
    flag: FLAGS[row.status] || "UNKNOWN",
    confidence: finiteOrNull(row.confidence),
    sortOrder: index,
    source: row.source === "ai" ? "ai" : row.source === "ocr" ? "ocr" : null,
    aiCheck: ["agree", "disagree", "unchecked", "ai_only"].includes(row.aiCheck) ? row.aiCheck : null,
    aiValue: row.aiValue ? String(row.aiValue).slice(0, 60) : null,
  };
}

function metadataData(metadata = {}) {
  const clean = (v) => (v == null || String(v).trim() === "" ? null : String(v).trim().slice(0, 160));
  return {
    reportType: clean(metadata.reportType),
    labName: clean(metadata.labName),
    reportDate: clean(metadata.labDate),
    referringPhysician: clean(metadata.referringPhysician),
  };
}

// Shape matches what the receptionist OCR page renders: { metadata, confidence, rows }.
function formatReport(report) {
  return {
    id: report.id,
    patientId: report.patientId,
    status: report.status,
    originalFileName: report.originalFileName,
    mimeType: report.mimeType,
    fileSize: report.fileSize,
    ocrSource: report.ocrSource,
    confidence: report.ocrConfidence,
    ai: report.aiMode ? { mode: report.aiMode, model: report.aiModel, summary: report.aiSummary } : null,
    createdAt: report.createdAt,
    verifiedAt: report.verifiedAt,
    metadata: {
      reportType: report.reportType,
      labName: report.labName,
      labDate: report.reportDate,
      referringPhysician: report.referringPhysician,
    },
    rows: (report.results || []).map((r) => ({
      id: r.id,
      testCode: r.testCode,
      testName: r.testName,
      value: r.valueText,
      numericValue: r.value,
      unit: r.unit || "",
      referenceRange: r.referenceRange || "",
      refLow: r.refLow,
      refHigh: r.refHigh,
      status: r.flag.toLowerCase(),
      confidence: r.confidence,
      source: r.source ?? null,
      aiCheck: r.aiCheck ?? null,
      aiValue: r.aiValue ?? null,
    })),
  };
}

const evaluateRows = (rows, sex) =>
  callOcr("/evaluate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sex, rows }),
  });

/**
 * The optional AI reading, compared with the OCR rows. Never fails the scan: if the AI cannot be used the OCR
 * rows come back unchanged with a note saying why.
 */
async function withAiReading(mode, ocr, sex) {
  const ai = { aiMode: mode, aiModel: null, aiSummary: null };
  if (!ocr.aiInput?.found) {
    return { rows: ocr.rows || [], ai: { ...ai, aiSummary: "AI reader not used: the results table could not be located safely, so nothing was sent." } };
  }
  try {
    const reading = await ocrAiService.readWithAi({ mode, aiInput: ocr.aiInput });
    const { rows: evaluated } = reading.rows.length ? await evaluateRows(reading.rows, sex) : { rows: [] };
    const { rows, summary } = compareReadings(ocr.rows || [], evaluated);
    return { rows, ai: { aiMode: mode, aiModel: reading.model, aiSummary: [summary, reading.notes].filter(Boolean).join(" ").slice(0, 600) } };
  } catch (error) {
    logger.warn("ocr: AI reader failed, keeping the OCR reading", { mode, message: error?.message });
    return { rows: ocr.rows || [], ai: { ...ai, aiSummary: `AI reader not used: ${error?.message || "it failed"}`.slice(0, 600) } };
  }
}

/** Whether the receptionist may switch on the AI reader, and which modes. */
function aiReaderStatus() {
  const available = ocrAiService.ocrAiAvailable();
  return { available, modes: available ? ocrAiService.MODES : [] };
}

const withResults = { results: { orderBy: { sortOrder: "asc" } } };

async function getPatientOrFail(patientId) {
  const patient = await prisma.patient.findUnique({
    where: { id: Number(patientId) },
    select: { id: true, gender: true, dateOfBirth: true, assignedDoctorId: true },
  });
  if (!patient) throw new ValidationError("Patient not found");
  return patient;
}

async function extractReport(uploaderId, patientId, file, { aiMode = "off" } = {}) {
  if (!file) throw new ValidationError("No file provided. Send the report under the key 'file'.");
  const patient = await getPatientOrFail(patientId);
  const mode = ocrAiService.MODES.includes(aiMode) ? aiMode : null;
  if (mode && !ocrAiService.ocrAiAvailable()) throw new ValidationError("The AI reader is not available on this server. Scan with OCR only.");

  const form = new FormData();
  form.append("file", new Blob([file.buffer], { type: file.mimetype }), file.originalname || "report");
  form.append("sex", patient.gender);
  if (mode) form.append("ai", mode);
  const ocr = await callOcr("/extract", { method: "POST", body: form });
  const { rows, ai } = mode ? await withAiReading(mode, ocr, patient.gender) : { rows: ocr.rows || [], ai: {} };

  const storedFileName = `${crypto.randomUUID()}${EXTENSIONS[file.mimetype] || ""}`;
  await writeStoredFile(storedFileName, file.buffer);

  try {
    const report = await prisma.labDocument.create({
      data: {
        patientId: patient.id,
        uploadedById: uploaderId,
        originalFileName: (file.originalname || "report").slice(0, 200),
        storedFileName,
        mimeType: file.mimetype,
        fileSize: file.size,
        ...metadataData(ocr.metadata),
        ocrConfidence: finiteOrNull(ocr.confidence),
        ocrSource: ocr.source || null,
        rawText: ocr.rawText || null,
        ...ai,
        results: { create: rows.map((row, i) => toResultData(row, i, patient.id)) },
      },
      include: withResults,
    });
    logger.info("Lab report extracted", { reportId: report.id, patientId: patient.id, rows: report.results.length });
    return formatReport(report);
  } catch (error) {
    await fs.unlink(path.join(UPLOAD_DIR, storedFileName)).catch(() => {});
    throw error;
  }
}

// Verified rows become a clinical LabReport (source OCR) so they are flagged, trended, alerted on and used by
// risk scoring exactly like manual entries. Rows that cannot be mapped or converted safely stay on the document.
async function saveClinicalReport(patient, verifierId, { rows, labDate, labName, fileName }) {
  const { results, skipped } = toClinicalResults(rows);
  if (results.length === 0) return { saved: 0, skipped, reportId: null, alerts: null };

  // A date that is printed but cannot be read must not become today's date: the results would be filed as the latest ones.
  const when = readReportDate(labDate);
  if (when.status === "unreadable") {
    return { saved: 0, skipped, reportId: null, alerts: null, dateProblem: "unreadable", labDate: String(labDate).slice(0, 60) };
  }

  const report = await clinicalDataService.persistLabReport(patient, verifierId, {
    reportDate: when.date ?? new Date(),
    labName,
    notes: `Imported from scanned report ${fileName}`,
    source: "OCR",
    results,
  });
  return { saved: results.length, skipped, reportId: report.id, alerts: report.alerts, ...(when.status === "missing" ? { dateAssumed: true } : {}) };
}

async function removeClinicalReport(reportId) {
  if (reportId) await prisma.labReport.deleteMany({ where: { id: reportId } });
}

function verifyReport(reportId, args) {
  return serialised(reportId, () => verifyReportNow(reportId, args));
}

async function verifyReportNow(reportId, { patientId, metadata, rows, verifiedById }) {
  const existing = await prisma.labDocument.findUnique({
    where: { id: reportId },
    select: { id: true, patientId: true, clinicalReportId: true, originalFileName: true, labName: true, reportDate: true },
  });
  if (!existing) throw new ValidationError("Lab report not found");

  const patient = await getPatientOrFail(patientId ?? existing.patientId);
  const { rows: evaluated } = await callOcr("/evaluate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      sex: patient.gender,
      rows: rows.map((r) => ({
        testName: String(r.testName).trim(),
        value: String(r.value ?? "").trim(),
        unit: r.unit ? String(r.unit).trim() : "",
        referenceRange: r.referenceRange ? String(r.referenceRange).trim() : "",
        confidence: finiteOrNull(r.confidence),
        qualifier: r.qualifier || null,
      })),
    }),
  });

  const data = {
    patientId: patient.id,
    ...(metadata ? metadataData(metadata) : {}),
    status: "VERIFIED",
    verifiedAt: new Date(),
    results: {
      deleteMany: {},
      create: evaluated.map((row, i) => toResultData(row, i, patient.id)),
    },
  };

  // Build the new clinical report first: if it fails nothing has changed. The previous one (from an earlier
  // verification) is removed only once the document points at its replacement.
  const documentMeta = { ...existing, ...(metadata ? metadataData(metadata) : {}) };
  const clinical = await saveClinicalReport(patient, verifiedById, {
    rows: evaluated.map((row) => ({ ...row, numericValue: finiteOrNull(row.numericValue) })),
    labDate: documentMeta.reportDate,
    labName: documentMeta.labName,
    fileName: existing.originalFileName,
  });

  let report;
  try {
    report = await prisma.labDocument.update({
      where: { id: reportId },
      data: { ...data, clinicalReportId: clinical.reportId },
      include: withResults,
    });
  } catch (error) {
    await removeClinicalReport(clinical.reportId);
    throw error;
  }
  await removeClinicalReport(existing.clinicalReportId);

  logger.info("Lab report verified", { reportId, patientId: patient.id, rows: report.results.length, clinicalSaved: clinical.saved });
  return { report: formatReport(report), clinical };
}

async function assertCanView(user, patient) {
  if (user.role === "DOCTOR" && patient.assignedDoctorId !== user.id) {
    throw new ValidationError("You can only view lab reports for your assigned patients");
  }
}

async function listVerifiedForPatient(patientId) {
  const reports = await prisma.labDocument.findMany({
    where: { patientId, status: "VERIFIED" },
    include: withResults,
    orderBy: { createdAt: "desc" },
  });
  return reports.map(formatReport);
}

async function listForPatient(user, patientId, status) {
  const patient = await getPatientOrFail(patientId);
  await assertCanView(user, patient);

  // Doctors only ever see reviewed data.
  const effectiveStatus = user.role === "DOCTOR" ? "VERIFIED" : status;
  const reports = await prisma.labDocument.findMany({
    where: { patientId: patient.id, ...(effectiveStatus ? { status: effectiveStatus } : {}) },
    include: withResults,
    orderBy: { createdAt: "desc" },
  });
  return reports.map(formatReport);
}

async function getReportFile(user, reportId) {
  const report = await prisma.labDocument.findUnique({
    where: { id: reportId },
    select: { patientId: true, status: true, storedFileName: true, mimeType: true, originalFileName: true },
  });
  if (!report) throw new ValidationError("Lab report not found");
  const patient = await getPatientOrFail(report.patientId);
  await assertCanView(user, patient);
  if (user.role === "DOCTOR" && report.status !== "VERIFIED") throw new ValidationError("Lab report not found");

  return {
    buffer: await readStoredFile(report.storedFileName),
    mimeType: report.mimeType,
    originalFileName: report.originalFileName,
  };
}

async function deleteReport(reportId) {
  const report = await prisma.labDocument.findUnique({
    where: { id: reportId },
    select: { id: true, storedFileName: true, clinicalReportId: true },
  });
  if (!report) throw new ValidationError("Lab report not found");
  await prisma.labDocument.delete({ where: { id: reportId } });
  // A mistaken upload must not leave its values in the clinical record.
  await removeClinicalReport(report.clinicalReportId);
  await fs.unlink(path.join(UPLOAD_DIR, path.basename(report.storedFileName))).catch(() => {});
  logger.info("Lab report deleted", { reportId });
}

module.exports = {
  aiReaderStatus,
  extractReport,
  verifyReport,
  listForPatient,
  listVerifiedForPatient,
  getReportFile,
  deleteReport,
};
