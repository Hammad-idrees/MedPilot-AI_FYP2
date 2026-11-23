// What a doctor needs to judge an AI differential: exactly what the model was given, what it was not, and what
// kind of explanation it can offer.
//
// The diagnosis model is an external language model. It returns its reasoning and the findings it says
// support or argue against each diagnosis. It does not expose feature weights, so SHAP-style attribution
// (as used for the local risk models) does not apply. The explanation here is therefore transparency
// about inputs plus the model's own stated evidence, which the doctor must check against the patient.

const COLAB_PATH = "/api/diagnose";

const present = (v) => (Array.isArray(v) ? v.length > 0 : v !== undefined && v !== null && String(v).trim() !== "");

/**
 * @param {object} a
 * @param {string} a.servicePath which model endpoint answered; the Colab service takes a reduced payload
 * @param {{labResults:number, vitalsRecords:number}} a.recorded how much is on record but is not sent
 */
function describeModelInputs({ servicePath, age, gender, weight, chiefComplaint, symptoms, vitals, additionalNotes, chronicDiseases, allergies, recorded, truncated = [] }) {
  const sendsComplaint = servicePath !== COLAB_PATH;

  const sent = [
    { label: "Age", value: age },
    { label: "Sex", value: gender },
    { label: "Symptoms", value: symptoms },
    { label: "Vitals you typed", value: vitals },
    { label: "Chronic conditions", value: chronicDiseases },
    { label: "Allergies", value: allergies },
    { label: "Additional notes", value: additionalNotes },
    ...(sendsComplaint ? [{ label: "Chief complaint", value: chiefComplaint }, { label: "Weight (kg)", value: weight }] : []),
  ];

  const inputsSent = sent.filter((i) => present(i.value)).map((i) => ({ label: i.label, value: Array.isArray(i.value) ? i.value.join(", ") : String(i.value) }));
  const inputsEmpty = sent.filter((i) => !present(i.value)).map((i) => i.label);

  const notSent = [
    "Name, CNIC, phone number, date of birth and record number",
    "Laboratory results, unless you typed them into the additional notes",
    "Imaging, previous visits, prescriptions and the patient's saved medicines",
  ];
  if (!sendsComplaint) notSent.push("Chief complaint (this model service only receives the symptom list)");

  const unusedRecords = [];
  if (recorded?.labResults > 0) unusedRecords.push(`${recorded.labResults} lab result${recorded.labResults === 1 ? "" : "s"} on record`);
  if (recorded?.vitalsRecords > 0) unusedRecords.push(`${recorded.vitalsRecords} vitals record${recorded.vitalsRecords === 1 ? "" : "s"} on record`);

  return {
    method:
      "External language model. It states its own reasoning and the findings for and against each diagnosis. It does not expose feature weights, so numerical attribution (as for the risk scores) is not available.",
    inputsSent,
    inputsEmpty,
    // inputs the service received only in part, because it limits how much text it takes
    truncated,
    notSent,
    recordedButNotSent: unusedRecords,
    limitations: [
      "The confidence figures are the model's own estimate, not a calibrated probability.",
      "Evidence lists are the model's claims about the text it was given. Verify each one against the patient.",
      "The model cannot see anything listed under 'not sent'; a diagnosis that depends on it may be missed.",
    ],
  };
}

/**
 * The Claude provider receives the patient's recorded vitals and recent labs as well, so the explanation lists them.
 * @param {object} a
 * @param {string} a.model the model that actually answered (a fallback model if the first one declined)
 * @param {Array} a.recordedLabs labs sent, already reduced to the latest value per test
 * @param {number} a.labsNotSent recorded results that were older than the window or over the cap
 */
function describeClaudeInputs({ model, age, gender, weight, heightCm, chiefComplaint, symptoms, vitals, additionalNotes, chronicDiseases, allergies, currentMedications, recordedVitals, recordedLabs = [], labReportsAttached = 0, labsNotSent = 0 }) {
  const sent = [
    { label: "Age", value: age },
    { label: "Sex", value: gender },
    { label: "Weight (kg)", value: weight },
    { label: "Height (cm)", value: heightCm },
    { label: "Chief complaint", value: chiefComplaint },
    { label: "Symptoms", value: symptoms },
    { label: "Vitals you typed", value: vitals },
    { label: "Additional notes", value: additionalNotes },
    { label: "Chronic conditions", value: chronicDiseases },
    { label: "Allergies", value: allergies },
    { label: "Current medicines", value: currentMedications },
    { label: "Latest recorded vitals", value: recordedVitals ? `recorded ${recordedVitals.daysAgo === 0 ? "today" : `${recordedVitals.daysAgo} day(s) ago`}` : null },
    {
      label: "Attached lab reports",
      value: labReportsAttached
        ? `${labReportsAttached} report${labReportsAttached === 1 ? "" : "s"}, ${recordedLabs.length} test${recordedLabs.length === 1 ? "" : "s"}` +
          (recordedLabs.length ? ` (latest value of each): ${recordedLabs.map((l) => l.testName).join(", ")}` : "")
        : null,
    },
  ];
  const notAttached = labReportsAttached
    ? `${labsNotSent} other lab result${labsNotSent === 1 ? "" : "s"} on record (in reports not attached, or older values of an attached test)`
    : `${labsNotSent} lab result${labsNotSent === 1 ? "" : "s"} on record (no lab report was attached)`;

  return {
    method: `${model}, a general-purpose language model from Anthropic, read the case below and returned a ranked differential in a fixed format. It states its own reasoning and the findings for and against each diagnosis. Each diagnosis gets a confidence level by written rules: High needs a typical picture and a confirming or strongly characteristic result in the case; Medium fits well but is not yet confirmed; Low is possible and worth excluding but weakly supported. It does not expose feature weights, so numerical attribution (as for the risk scores) is not available.`,
    inputsSent: sent.filter((i) => present(i.value)).map((i) => ({ label: i.label, value: Array.isArray(i.value) ? i.value.join(", ") : String(i.value) })),
    inputsEmpty: sent.filter((i) => !present(i.value)).map((i) => i.label),
    truncated: [],
    notSent: [
      "Name, CNIC, phone number, date of birth, blood group and record number",
      "Exact dates (results are described as 'N days ago')",
      "Free-text notes saved with vitals and lab reports, and the laboratory's name",
      "Imaging, previous visits, diagnoses and prescriptions",
    ],
    recordedButNotSent: labsNotSent > 0 ? [notAttached] : [],
    limitations: [
      "The confidence levels are the model's judgement against those rules, not a calibrated probability.",
      "Evidence lists are the model's claims about the text it was given. Verify each one against the patient.",
      "The model was not trained or validated on this hospital's patients; treat the differential as a prompt for your own reasoning.",
    ],
  };
}

/**
 * The local statistical model: what it read, how it computes the probabilities, and what it cannot see.
 * @param {object} a
 * @param {object} a.model sanitised model answer (its modelType describes the selected model)
 */
function describeStatisticalInputs({ model, chiefComplaint, symptoms, vitals, labsSent = 0, labReportsAttached = 0, recordedVitalsUsed = false }) {
  const sent = [
    { label: "Chief complaint", value: chiefComplaint },
    { label: "Symptoms", value: symptoms },
    { label: "Vitals you typed", value: vitals },
    { label: "Latest recorded vitals", value: recordedVitalsUsed ? "recorded within the last 3 days" : null },
    {
      label: "Selected lab reports",
      value: labReportsAttached ? `${labReportsAttached} report${labReportsAttached === 1 ? "" : "s"}, ${labsSent} result${labsSent === 1 ? "" : "s"} (every result was given to the model)` : null,
    },
  ];
  return {
    method:
      `MedPilot's own statistical model (${model.modelType || "trained locally"}), running inside this system with no external service. ` +
      "Your symptoms are matched to its symptom list; the model gives a calibrated probability for each of the diseases it covers; lab results and vital " +
      "signs then adjust those probabilities with likelihood ratios (a Bayes update). The factors listed for each diagnosis are exact, not estimates: " +
      "for a symptom, by what factor it multiplies the odds of that disease (the model is re-run without it); for a lab or vital-sign finding, its likelihood ratio.",
    inputsSent: sent.filter((i) => present(i.value)).map((i) => ({ label: i.label, value: Array.isArray(i.value) ? i.value.join(", ") : String(i.value) })),
    inputsEmpty: sent.filter((i) => !present(i.value)).map((i) => i.label),
    truncated: [],
    notSent: [
      "Name, CNIC, phone number, date of birth and record number (nothing leaves this system)",
      "Age, sex, chronic conditions, allergies and current medicines: the model was not trained on them",
      "Additional notes (only the chief complaint and symptoms are read for symptoms)",
    ],
    recordedButNotSent: [],
    limitations: [
      "Trained on public datasets, not on patients from this hospital; covers a fixed set of common diseases only.",
      "Probabilities assume the patient has one of the diseases it covers; a low top probability means the case is uncertain or outside them.",
      "The lab and vital-sign likelihood ratios are approximate and have not yet been clinically reviewed.",
    ],
  };
}

module.exports = { describeModelInputs, describeClaudeInputs, describeStatisticalInputs, COLAB_PATH };
