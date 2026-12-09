// What each voice tool does. The tool list the model sees lives in backend/services/voiceTokenService.js.
// Each handler shows the full result on screen and returns only a short summary without patient names to the model.
import { listAlerts, listFollowUps } from "../../alerts/services/alertsService";
import { createVitals, fetchOverview } from "../../clinicalData/services/clinicalDataService";
import { getLabInterpretation } from "../../decisionSupport/services/decisionSupportService";
import { runClinicalDiagnosis } from "../../clinicalSupport/services/clinicalSupportService";
import { runSafetyCheck } from "../../medicationSafety/services/medicationSafetyService";
import { fetchTriage, runAssessment } from "../../predictive/services/predictiveService";
import { buildBriefing, forModel } from "./briefing";
import { answerInterview, finishInterview, startInterview } from "./interview";
import { readVitals, toCelsius } from "./vitals";

const NEEDS_PATIENT = { error: "No patient is selected. Ask the doctor to select one, or run the morning round and open one." };
const AWAITING = { status: "waiting_for_doctor", message: "The card is on screen. Nothing is saved until the doctor presses Save." };
const UNCHECKED_KEYS = ["unrecognised", "unrecognisedExisting", "doseUnchecked", "interactionUnchecked"];

const clean = (value, max) => String(value ?? "").trim().slice(0, max);
const percent = (p) => (Number.isFinite(p) ? `${Math.round(p * 100)}%` : null);

async function morningRound(_args, { token, setPriority, show }) {
  const data = await fetchTriage(token);
  const top = (data.patients || []).slice(0, 3);
  setPriority(top);
  show({ kind: "priority", title: "Morning round", patients: top });
  if (!top.length) return { patients: [], message: "No assigned adult patients were found." };
  return {
    patients: top.map((p, i) => ({
      rank: i + 1,
      age: p.age,
      gender: p.gender,
      score: p.score,
      reasons: (p.components || []).filter((c) => c.points > 0).map((c) => c.label),
    })),
    note: "The score orders a worklist. It is not a diagnosis.",
  };
}

async function openPriorityPatient({ rank }, { getPriority, openPatient }) {
  const patient = getPriority()[Number(rank) - 1];
  if (!patient) return { error: "That rank is not on the list. Run the morning round first." };
  openPatient({ id: patient.id, name: patient.fullName });
  return { status: "opened", rank: Number(rank) };
}

async function checkMedication({ drugs }, { token, patient, show }) {
  const prescription = (Array.isArray(drugs) ? drugs : [])
    .map((d) => ({ drugName: clean(d?.drugName, 100), dose: clean(d?.dose, 50), frequency: clean(d?.frequency, 50) }))
    .filter((d) => d.drugName)
    .slice(0, 30);
  if (!prescription.length) return { error: "No drug name was given. Ask which drug." };

  const { result } = await runSafetyCheck(token, { patientId: patient.id, prescription });
  const { summary, flags } = result;
  const fullyChecked = !UNCHECKED_KEYS.some((key) => summary[key]?.length);
  show({ kind: "medication", title: "Medication safety", patient, prescription, flags, summary, fullyChecked });

  let verdict = "The rules raised flags.";
  if (!fullyChecked) verdict = "Not everything could be checked, so it cannot be called safe.";
  else if (summary.safe) verdict = "No problem was found by the rules.";
  return {
    drugs: prescription.map((d) => d.drugName),
    critical: summary.critical,
    warnings: summary.warning,
    flags: flags.slice(0, 5).map((f) => ({ severity: f.severity, message: f.message })),
    fullyChecked,
    verdict,
  };
}

async function diagnose({ chiefComplaint, symptoms, daysOfIllness }, { token, patient, show }) {
  const list = (Array.isArray(symptoms) ? symptoms : []).map((s) => clean(s, 200)).filter(Boolean).slice(0, 40);
  if (!list.length) return { error: "No symptoms were given. Ask for the symptoms." };
  const payload = { patientId: patient.id, chiefComplaint: clean(chiefComplaint, 500) || list[0], symptoms: list };
  const days = Number(daysOfIllness);
  if (daysOfIllness != null && Number.isInteger(days) && days >= 0 && days <= 365) payload.daysOfIllness = days;

  const report = await runClinicalDiagnosis(token, payload);
  const differentials = (report.differentials || []).slice(0, 3);
  show({ kind: "diagnosis", title: "Differential diagnosis", patient, symptoms: list, differentials, report });
  if (!differentials.length) {
    const model = report.statisticalModel || {};
    // The model worked but no disease reached its confidence threshold. Say so, and give the closest matches as weak suggestions,
    // instead of reporting "no result": the doctor should hear that more symptoms or findings are needed.
    if (model.abstained) {
      const closest = (model.probabilities || []).slice(0, 3).map((d) => ({ diagnosis: d.label || d.disease, probability: percent(d.probability) }));
      return {
        differentials: [],
        abstained: true,
        closestMatches: closest,
        message: model.message || "No disease reached the confidence threshold.",
        note: "The model ran but is not confident. Say that plainly, name the closest matches as weak suggestions only, and ask for more symptoms, how long, or vitals and labs.",
      };
    }
    return { differentials: [], message: report.explanation || model.message || model.reason || "The diagnosis model is not available right now." };
  }
  return {
    differentials: differentials.map((d) => ({ diagnosis: d.diagnosis, probability: percent(d.probability), urgency: d.urgency })),
    urgentFlags: (report.urgentFlags || []).slice(0, 3),
    note: "Suggestions from the model for the doctor to judge, not a confirmed diagnosis.",
  };
}

// Reads the record from four places at once and ranks what matters. Reads only: nothing is written, so it needs no Save.
async function patientBriefing(_args, { token, patient, show, getPriority }) {
  const [overview, interpretation, alerts, followUps] = await Promise.allSettled([
    fetchOverview(token, patient.id),
    getLabInterpretation(token, patient.id),
    listAlerts(token),
    listFollowUps(token),
  ]);
  if (overview.status === "rejected") throw overview.reason; // without the record there is nothing to brief
  const ok = (r) => (r.status === "fulfilled" ? r.value : null);
  const mine = (rows) => (rows || []).filter((r) => r.patientId === patient.id);

  const briefing = buildBriefing({
    overview: overview.value,
    interpretation: ok(interpretation),
    alerts: mine(ok(alerts)?.alerts),
    followUps: mine(ok(followUps)?.followUps),
    triage: (getPriority() || []).find((p) => p.id === patient.id),
  });
  // A part that could not load is said so, rather than left out as if it were clear.
  const missing = [["lab results", interpretation], ["alerts", alerts], ["follow-ups", followUps]].filter(([, r]) => r.status === "rejected").map(([name]) => name);
  if (missing.length) briefing.items.push({ level: "info", source: "system", text: `Could not load: ${missing.join(", ")}.` });

  show({ kind: "briefing", title: "Patient briefing", patient, briefing });
  return forModel(briefing);
}

async function recordVitals(args, { patient, show }) {
  const input = { ...args };
  if (input.temperatureC == null && input.temperatureF != null) input.temperatureC = toCelsius(input.temperatureF);
  const { values, errors } = readVitals(input);
  if (errors.length) return { error: errors.join(". ") };
  show({ kind: "vitals", title: "Save vital signs?", patient, values });
  return { ...AWAITING, values };
}

async function assessRisk(_args, { patient, show }) {
  show({ kind: "risk-confirm", title: "Run and save a risk assessment?", patient });
  return AWAITING;
}

// ---- run only when the doctor presses Save ------------------------------------------------------

export async function saveVitals(token, patient, input) {
  const { values, errors } = readVitals(input);
  if (errors.length) throw new Error(errors.join(". "));
  await createVitals(token, { patientId: patient.id, ...values });
  return { view: { kind: "saved", title: "Vital signs saved", patient }, summary: "The doctor pressed Save and the vital signs were saved." };
}

export async function saveRiskAssessment(token, patient) {
  const assessment = await runAssessment(token, patient.id, {});
  const conditions = assessment.conditions || [];
  const spoken = conditions.map((c) => {
    const chance = percent(c.probability);
    return `${c.label}: ${c.category || "not available"}${chance ? ` (${chance})` : ""}`;
  });
  return {
    view: { kind: "risk", title: "Risk assessment saved", patient, conditions },
    summary: `The risk assessment was run and saved. ${spoken.join("; ")}`,
  };
}

const HANDLERS = {
  morning_round: { run: morningRound },
  open_priority_patient: { run: openPriorityPatient },
  patient_briefing: { run: patientBriefing, needsPatient: true },
  check_medication: { run: checkMedication, needsPatient: true },
  run_diagnosis: { run: diagnose, needsPatient: true },
  record_vitals: { run: recordVitals, needsPatient: true },
  assess_risk: { run: assessRisk, needsPatient: true },
  start_interview: { run: startInterview },
  answer_interview: { run: answerInterview },
  finish_interview: { run: finishInterview },
};

/** Runs one tool call. Never throws: a failure becomes an `error` the assistant can say aloud. */
export async function runTool(name, args, deps) {
  const tool = HANDLERS[name];
  if (!tool) return { error: "Unknown tool." };
  const patient = deps.getPatient();
  if (tool.needsPatient && !patient) return NEEDS_PATIENT;
  try {
    return await tool.run(args || {}, { ...deps, patient });
  } catch (error) {
    deps.show({ kind: "error", title: "Could not do that", message: error?.message || "Request failed" });
    return { error: "The request failed. The reason is shown on screen." };
  }
}
