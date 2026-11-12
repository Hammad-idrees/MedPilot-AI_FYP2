const prisma = require("../utils/prisma");
const logger = require("../utils/logger");
const { ValidationError } = require("../utils/errors");
const { describeModelInputs, describeClaudeInputs, COLAB_PATH } = require("../utils/diagnosisExplainability");
const { requestClaudeDiagnosis } = require("./claudeDiagnosisService");

// Claude is the diagnosis engine. There is deliberately no automatic fallback to the older external model
// (AI_ENGINE_URL, e.g. the Colab notebook): without a key the page says Claude is not configured. The external
// path runs only when DIAGNOSIS_PROVIDER=external is set on purpose.
function diagnosisProvider() {
  return String(process.env.DIAGNOSIS_PROVIDER || "").trim().toLowerCase() === "external" ? "external" : "anthropic";
}

const VITALS_WINDOW_DAYS = 30;
const MAX_LABS_SENT = 50;
const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (date) => Math.max(0, Math.floor((Date.now() - new Date(date).getTime()) / DAY_MS));
const ABNORMAL_FIRST = { CRITICAL_LOW: 0, CRITICAL_HIGH: 0, LOW: 1, HIGH: 1, NORMAL: 2, NO_REFERENCE: 2 };

// The lab reports the doctor attached, checked against the patient. Any id that is not this patient's report
// rejects the whole request rather than being silently dropped.
async function attachedLabResults(patientId, labReportIds) {
  const ids = [...new Set((labReportIds || []).map(Number))];
  if (!ids.length) return { ids, results: [] };
  const owned = await prisma.labReport.count({ where: { id: { in: ids }, patientId } });
  if (owned !== ids.length) throw new ValidationError("One or more selected lab reports do not belong to this patient.");
  const results = await prisma.labResult.findMany({
    where: { labReportId: { in: ids } },
    select: { testCode: true, testName: true, value: true, unit: true, refLow: true, refHigh: true, flag: true, labReport: { select: { reportDate: true } } },
    orderBy: [{ labReport: { reportDate: "desc" } }, { id: "asc" }],
  });
  return { ids, results };
}

// De-identified clinical record for the model: from the lab reports the doctor attached (none, one or several), the
// latest value of each test (abnormal ones first when there are too many), and the latest vitals. Exact dates,
// notes and lab names are left out.
async function gatherClinicalContext(patientId, { labReportIds = [] } = {}) {
  const now = Date.now();
  const [{ ids, results }, vitals] = await Promise.all([
    attachedLabResults(patientId, labReportIds),
    prisma.vitals.findFirst({
      where: { patientId, recordedAt: { gte: new Date(now - VITALS_WINDOW_DAYS * DAY_MS) } },
      orderBy: { recordedAt: "desc" },
      select: { systolicBp: true, diastolicBp: true, heartRate: true, respiratoryRate: true, temperatureC: true, spo2: true, glucoseMgDl: true, weightKg: true, recordedAt: true },
    }),
  ]);

  const latest = new Map();
  for (const r of results) if (!latest.has(r.testCode)) latest.set(r.testCode, r);
  const labs = [...latest.values()]
    .sort((a, b) => (ABNORMAL_FIRST[a.flag] ?? 2) - (ABNORMAL_FIRST[b.flag] ?? 2))
    .slice(0, MAX_LABS_SENT)
    .map((r) => ({
      testName: r.testName,
      value: r.value,
      unit: r.unit,
      refLow: r.refLow,
      refHigh: r.refHigh,
      flag: r.flag,
      daysAgo: daysAgo(r.labReport.reportDate),
    }));

  const totalOnRecord = await prisma.labResult.count({ where: { labReport: { patientId } } });
  const { recordedAt, ...vitalSigns } = vitals || {};
  return {
    labs,
    labReportsAttached: ids.length,
    labsNotSent: Math.max(0, totalOnRecord - labs.length),
    vitals: vitals ? { ...vitalSigns, daysAgo: daysAgo(recordedAt) } : null,
  };
}

// The reduced Colab service gets short fields; text beyond these lengths is cut (see toColabDiagnosisPayload).
const COLAB_LIMITS = { symptoms: 260, vitals: 200, history: 260, notes: 320 };

// Which of the doctor's inputs the Colab service would not receive in full, so the explanation can say so.
function colabTruncations({ symptoms, vitals, additionalNotes, chronicDiseases, allergies }) {
  const cut = [];
  if (symptoms.join(", ").length > COLAB_LIMITS.symptoms) cut.push(`Symptoms (only the first ${COLAB_LIMITS.symptoms} characters were sent)`);
  if (String(vitals || "").length > COLAB_LIMITS.vitals) cut.push(`Vitals (only the first ${COLAB_LIMITS.vitals} characters were sent)`);
  if ([chronicDiseases, allergies].filter(Boolean).join("; ").length > COLAB_LIMITS.history) {
    cut.push(`Chronic conditions and allergies (only the first ${COLAB_LIMITS.history} characters of the two together were sent, so allergies may be missing)`);
  }
  if (String(additionalNotes || "").length > COLAB_LIMITS.notes) cut.push(`Additional notes (only the first ${COLAB_LIMITS.notes} characters were sent)`);
  return cut;
}

async function countRecordedData(patientId) {
  try {
    const [labResults, vitalsRecords] = await Promise.all([
      prisma.labResult.count({ where: { labReport: { patientId } } }),
      prisma.vitals.count({ where: { patientId } }),
    ]);
    return { labResults, vitalsRecords };
  } catch (error) {
    logger.warn("Could not count recorded data for the explanation", { patientId, message: error.message });
    return { labResults: 0, vitalsRecords: 0 };
  }
}

function aiEngineFetchTimeoutMs() {
  const raw = process.env.AI_ENGINE_TIMEOUT_MS;
  const n = raw != null && raw !== "" ? Number(raw) : NaN;
  if (Number.isFinite(n) && n > 0) return n;
  // CPU LLM inference can take many minutes; avoid hanging forever without feedback.
  return 900_000;
}

function clampText(value, max = 320) {
  const str = String(value || "").trim();
  if (!str) return "";
  return str.length > max ? `${str.slice(0, max)}...` : str;
}

function toColabDiagnosisPayload(payload, attempt = 1) {
  const patient = payload?.patient || {};
  const clinical = payload?.clinicalInput || {};
  const symptoms = Array.isArray(clinical.symptoms) ? clinical.symptoms.filter(Boolean).join(", ") : "";
  const strictJsonHint =
    attempt > 1
      ? " Output strictly valid JSON only. No markdown, no prose, no trailing commas."
      : "";
  return {
    age: String(patient.age ?? ""),
    sex: String(patient.gender ?? ""),
    symptoms: clampText(symptoms, COLAB_LIMITS.symptoms),
    vitals: clampText(clinical.vitals || "", COLAB_LIMITS.vitals),
    history: clampText([patient.chronicDiseases, patient.allergies].filter(Boolean).join("; "), COLAB_LIMITS.history),
    labs: clampText(`${clinical.additionalNotes || ""}${strictJsonHint}`, COLAB_LIMITS.notes),
  };
}

const MAX_URGENT_FLAGS = 20;
const MAX_URGENT_FLAG_CHARS = 300;

// The external AI is not trusted to send plain text: anything else is dropped so the flags can be shown and saved.
function cleanUrgentFlags(flags) {
  if (!Array.isArray(flags)) return [];
  return flags
    .filter((flag) => typeof flag === "string" && flag.trim())
    .map((flag) => flag.trim().slice(0, MAX_URGENT_FLAG_CHARS))
    .slice(0, MAX_URGENT_FLAGS);
}

function normalizeExternalDiagnosisResponse(json) {
  if (Array.isArray(json?.differentials)) return json;
  if (Array.isArray(json?.data?.differentials)) {
    return {
      differentials: json.data.differentials,
      explanation: json.data.explanation || json.data.notes || null,
    };
  }
  if (Array.isArray(json?.data?.differential_diagnoses)) {
    const d = json.data;
    const globalInvestigations = Array.isArray(d.recommended_investigations)
      ? d.recommended_investigations
      : [];
    return {
      differentials: d.differential_diagnoses.map((item, index) => ({
        rank: Number(item.rank) || index + 1,
        diagnosis: item.diagnosis || "Unknown diagnosis",
        confidence: Number(item.confidence) || 0,
        reasoning: item.reasoning ? String(item.reasoning) : null,
        evidenceFor: Array.isArray(item.supporting_features) && item.supporting_features.length
          ? item.supporting_features
          : [],
        evidenceAgainst: Array.isArray(item.against_features) && item.against_features.length
          ? item.against_features
          : [],
        recommendedNextTests:
          Array.isArray(item.recommended_tests) && item.recommended_tests.length
            ? item.recommended_tests
            : [],
        urgency: item.urgency || "routine",
      })),
      investigations: globalInvestigations,
      urgentFlags: Array.isArray(d.urgent_flags) ? d.urgent_flags : [],
      treatmentGuidance: d.treatment_guidance
        ? {
            firstLine: d.treatment_guidance.first_line || null,
            notes: d.treatment_guidance.notes || null,
          }
        : null,
      followUp: d.follow_up ? String(d.follow_up) : null,
      explanation: d.explanation || d.notes || null,
    };
  }
  throw new ValidationError("AI engine returned invalid differential response");
}

function shouldRetryColabResponse(status, bodyText) {
  if (status < 500) return false;
  const text = String(bodyText || "").toLowerCase();
  return (
    text.includes("expecting ',' delimiter") ||
    text.includes("no json in response") ||
    text.includes("jsondecodeerror")
  );
}

async function requestExternalAiEngine(payload) {
  const baseUrl = process.env.AI_ENGINE_URL;
  if (!baseUrl) {
    throw new ValidationError(
      "AI_ENGINE_URL is not configured. Configure backend to call ai-engine /predict service.",
    );
  }

  const normalizedBase = baseUrl.replace(/\/$/, "");
  const preferredPath = process.env.AI_ENGINE_DIAGNOSIS_PATH;
  const paths = preferredPath
    ? [preferredPath]
    : ["/predict", COLAB_PATH];
  const timeoutMs = aiEngineFetchTimeoutMs();
  const errors = [];

  for (const path of paths) {
    const endpointPath = path.startsWith("/") ? path : `/${path}`;
    const url = `${normalizedBase}${endpointPath}`;
    const maxAttempts = endpointPath === COLAB_PATH ? 5 : 1;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      let response;
      try {
        const bodyPayload = endpointPath === COLAB_PATH ? toColabDiagnosisPayload(payload, attempt) : payload;
        const init = {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            // Required by ngrok free domains to bypass browser interstitial.
            "ngrok-skip-browser-warning": "true",
          },
          body: JSON.stringify(bodyPayload),
        };
        if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
          init.signal = AbortSignal.timeout(timeoutMs);
        }
        response = await fetch(url, init);
      } catch (error) {
        const name = error?.name || "";
        if (name === "TimeoutError" || name === "AbortError") {
          throw new ValidationError(
            `AI engine request timed out after ${Math.round(timeoutMs / 1000)}s. ` +
              "The external model may be loading or generating slowly; increase AI_ENGINE_TIMEOUT_MS if needed.",
          );
        }
        errors.push(`Could not connect to ${url}: ${error?.message || "fetch failed"}`);
        break;
      }

      if (response.status === 404) {
        errors.push(`Endpoint not found at ${url}`);
        break;
      }

      if (!response.ok) {
        const text = await response.text();
        if (attempt < maxAttempts && endpointPath === COLAB_PATH && shouldRetryColabResponse(response.status, text)) {
          logger.warn("Colab diagnose returned invalid JSON output; retrying", {
            url,
            attempt,
            status: response.status,
          });
          // brief backoff to avoid hitting the same transient generation state repeatedly
          await new Promise((resolve) => setTimeout(resolve, 350 * attempt));
          continue;
        }
        throw new ValidationError(
          `AI engine request failed (${response.status}) at ${url}: ${text || "Unknown error"}`,
        );
      }

      const json = await response.json();
      // which endpoint answered decides what the model was actually given (see diagnosisExplainability)
      return { ...normalizeExternalDiagnosisResponse(json), servicePath: endpointPath };
    }
  }

  throw new ValidationError(
    `AI engine endpoint mismatch. Tried ${paths.join(", ")} at ${normalizedBase}. ${errors.join(" | ")}`,
  );
}

// The external model is a third party outside this system, so it only receives what a diagnosis needs.
// Direct identifiers (name, CNIC, phone, date of birth, record id) never leave the server.
function minimalPatientForModel(patient, age, gender) {
  return {
    age,
    gender,
    weight: patient.weight ?? undefined,
    allergies: patient.allergies || undefined,
    chronicDiseases: patient.chronicDiseases || undefined,
  };
}

function calculateAge(dateOfBirth) {
  if (!dateOfBirth) return null;
  const dob = new Date(dateOfBirth);
  if (Number.isNaN(dob.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - dob.getFullYear();
  const m = now.getMonth() - dob.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < dob.getDate())) age -= 1;
  return age;
}

async function getAssignedPatient(doctorUserId, patientId) {
  const patient = await prisma.patient.findUnique({
    where: { id: patientId },
    select: {
      id: true,
      fullName: true,
      dateOfBirth: true,
      gender: true,
      bloodGroup: true,
      weight: true,
      heightCm: true,
      allergies: true,
      chronicDiseases: true,
      currentMedications: true,
      assignedDoctorId: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  if (!patient) throw new ValidationError("Patient not found");
  if (patient.assignedDoctorId !== doctorUserId) {
    throw new ValidationError("You can only request support for your assigned patients");
  }
  return patient;
}

async function getDifferentialForAssignedPatient(doctorUserId, patientId) {
  const patient = await getAssignedPatient(doctorUserId, patientId);
  if (diagnosisProvider() === "anthropic") {
    // A differential without a presenting complaint is not meaningful, and every call is billed.
    throw new ValidationError("Use the diagnosis form: the AI needs the presenting complaint and symptoms.");
  }

  // Only what the model needs to reason about the patient: no name, date of birth, id or contact details.
  const payload = { patient: minimalPatientForModel(patient, calculateAge(patient.dateOfBirth), patient.gender) };

  const external = await requestExternalAiEngine(payload);
  logger.info("Clinical differential generated from ai-engine", {
    patientId,
    doctorUserId,
  });
  return {
    source: "ai-engine",
    generatedAt: new Date().toISOString(),
    patientId: patient.id,
    differentials: external.differentials,
    explanation: external.explanation || null,
    disclaimer:
      "Clinical decision support only. Use physician judgment and local protocols before diagnosis or treatment.",
  };
}

async function runDiagnosisForAssignedPatient(doctorUserId, payload) {
  const patient = await getAssignedPatient(doctorUserId, Number(payload.patientId));
  const age = Number.isFinite(Number(payload.age))
    ? Number(payload.age)
    : calculateAge(patient.dateOfBirth);
  const gender = payload.gender || patient.gender || "OTHER";
  const chiefComplaint = String(payload.chiefComplaint || "").trim();
  const symptoms = Array.isArray(payload.symptoms)
    ? payload.symptoms.map((s) => String(s).trim()).filter(Boolean)
    : [];

  if (!chiefComplaint) throw new ValidationError("chiefComplaint is required");
  if (!symptoms.length) throw new ValidationError("At least one symptom is required");

  const vitals = String(payload.vitals || "").trim();

  if (diagnosisProvider() === "anthropic") {
    return runClaudeDiagnosis({
      patient,
      age,
      gender,
      chiefComplaint,
      symptoms,
      vitals,
      additionalNotes: String(payload.additionalNotes || "").trim(),
      labReportIds: Array.isArray(payload.labReportIds) ? payload.labReportIds : [],
    });
  }

  const aiPayload = {
    patient: minimalPatientForModel(patient, age, gender),
    clinicalInput: {
      chiefComplaint,
      symptoms,
      vitals,
      additionalNotes: payload.additionalNotes || "",
    },
  };

  // read before the model call: it can take minutes, and a database error afterwards must not throw its answer away
  const recorded = await countRecordedData(patient.id);

  const external = await requestExternalAiEngine(aiPayload);
  const top3 = (external.differentials || []).slice(0, 3).map((d, i) => ({
    rank: i + 1,
    diagnosis: d.diagnosis,
    confidence: d.confidence,
    reasoning: d.reasoning || null,
    evidenceFor: d.evidenceFor || [],
    evidenceAgainst: d.evidenceAgainst || [],
    recommendedNextTests: d.recommendedNextTests || [],
    urgency: d.urgency || "routine",
  }));

  return {
    source: "ai-engine",
    generatedAt: new Date().toISOString(),
    patientId: patient.id,
    explainability: describeModelInputs({
      servicePath: external.servicePath,
      age,
      gender,
      weight: patient.weight ?? undefined,
      chiefComplaint,
      symptoms,
      vitals,
      additionalNotes: payload.additionalNotes || "",
      chronicDiseases: patient.chronicDiseases,
      allergies: patient.allergies,
      recorded,
      truncated: external.servicePath === COLAB_PATH ? colabTruncations({ symptoms, vitals, additionalNotes: payload.additionalNotes || "", chronicDiseases: patient.chronicDiseases, allergies: patient.allergies }) : [],
    }),
    patientSnapshot: {
      fullName: patient.fullName,
      age,
      gender,
      bloodGroup: patient.bloodGroup,
      weight: patient.weight ?? null,
    },
    inputs: { chiefComplaint, symptoms, vitals, additionalNotes: payload.additionalNotes || "" },
    differentials: top3,
    investigations: external.investigations || [],
    urgentFlags: cleanUrgentFlags(external.urgentFlags),
    treatmentGuidance: external.treatmentGuidance || null,
    followUp: external.followUp || null,
    explanation: external.explanation || null,
    disclaimer:
      "Clinical decision support only. Use physician judgment and local protocols before diagnosis or treatment.",
  };
}

const DISCLAIMER = "Clinical decision support only. Use physician judgment and local protocols before diagnosis or treatment.";

async function runClaudeDiagnosis({ patient, age, gender, chiefComplaint, symptoms, vitals, additionalNotes, labReportIds }) {
  // gathered before the model call: a database failure or a wrong report id here costs nothing
  const context = await gatherClinicalContext(patient.id, { labReportIds });
  const caseData = {
    age,
    gender,
    weightKg: patient.weight ?? null,
    heightCm: patient.heightCm ?? null,
    chronicDiseases: patient.chronicDiseases,
    allergies: patient.allergies,
    currentMedications: patient.currentMedications,
    chiefComplaint,
    symptoms,
    vitals,
    additionalNotes,
    recordedVitals: context.vitals,
    recordedLabs: context.labs,
    labReportsAttached: context.labReportsAttached,
  };
  const answer = await requestClaudeDiagnosis(caseData);

  return {
    source: "anthropic",
    model: answer.model,
    generatedAt: new Date().toISOString(),
    patientId: patient.id,
    explainability: describeClaudeInputs({
      model: answer.model,
      age,
      gender,
      weight: caseData.weightKg ?? undefined,
      heightCm: caseData.heightCm ?? undefined,
      chiefComplaint,
      symptoms,
      vitals,
      additionalNotes,
      chronicDiseases: patient.chronicDiseases,
      allergies: patient.allergies,
      currentMedications: patient.currentMedications,
      recordedVitals: context.vitals,
      recordedLabs: context.labs,
      labReportsAttached: context.labReportsAttached,
      labsNotSent: context.labsNotSent,
    }),
    patientSnapshot: {
      fullName: patient.fullName,
      age,
      gender,
      bloodGroup: patient.bloodGroup,
      weight: patient.weight ?? null,
    },
    inputs: { chiefComplaint, symptoms, vitals, additionalNotes, labReportIds: [...new Set(labReportIds.map(Number))] },
    differentials: answer.differentials,
    investigations: answer.investigations,
    urgentFlags: cleanUrgentFlags(answer.urgentFlags),
    treatmentGuidance: answer.treatmentGuidance,
    followUp: answer.followUp,
    explanation: answer.explanation,
    disclaimer: DISCLAIMER,
  };
}

module.exports = {
  diagnosisProvider,
  gatherClinicalContext,
  cleanUrgentFlags,
  getDifferentialForAssignedPatient,
  runDiagnosisForAssignedPatient,
};
