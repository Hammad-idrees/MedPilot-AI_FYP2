// Care-gap rules: a table, so a clinic can later change an interval without touching code (Phase 4).
//
// A rule says WHEN it applies (a named signal, see utils/careGaps.js), WHAT counts as done (the measure), HOW OFTEN
// (maxIntervalDays) and WHERE the interval comes from (source). Only structured data is used: the risk profile's
// "known diabetes" flag, lab results and vitals. Medicines and diagnoses written as free text are never read, so a
// rule that depends on them (for example "on a statin") is not implemented.
//
//   id              stable key shown in the API
//   code            stable small integer stored as FollowUp.sourceId to de-duplicate follow-ups; never reuse or renumber
//   evaluator       "interval" (done within maxIntervalDays), "bpControl" (two latest readings), see careGaps.js
//   appliesWhen     name of a signal
//   measure         { kind: "lab", codes } | { kind: "lipidPanel" } | { kind: "bp" }
//   maxIntervalDays longest acceptable gap between two measurements
//   tighten         optional: when the last value of a lab is at or above `whenLastAtLeast`, use `maxIntervalDays` instead
//   stageIntervals  optional, kidney rules: shorter intervals by the GFR category of the latest eGFR, as
//                   [{ whenEgfrBelow, maxIntervalDays }] (see evaluateInterval in utils/careGaps.js). The shortest matching
//                   interval is used, never longer than the configured one, so a clinic override can shorten the base
//                   interval but can not loosen the stage minimum.
//   dueSoonDays     the rule shows "due_soon" this many days before it falls due
//   weight          points in the cohort triage score when overdue (due_soon and unknown count a third)

// How far back results are read. The care-gap messages quote it, and the loader in services/careFactsService.js uses it.
const SEARCHED_YEARS = 5;

const DAYS = { threeMonths: 91, sixMonths: 183, year: 365 };

const CARE_GAP_RULES = [
  {
    id: "hba1c-monitoring",
    code: 1,
    label: "HbA1c",
    evaluator: "interval",
    appliesWhen: "diabetes",
    measure: { kind: "lab", codes: ["HBA1C"] },
    maxIntervalDays: DAYS.sixMonths,
    tighten: { whenLastAtLeast: 7, maxIntervalDays: DAYS.threeMonths },
    dueSoonDays: 30,
    weight: 10,
    source:
      "ADA Standards of Care in Diabetes, section 6, recommendation 6.2 (2025 and 2026 editions): assess glycaemic status at least twice a year, " +
      "and more often (for example every 3 months) when goals are not met or treatment has changed. The goal of under 7% (6.3a) is appropriate for many adults, so a value of exactly 7.0% is not at goal and tightens the interval.",
    note: "The 7% line is a common goal, not every patient's goal. A last value of 7.0% or more counts as not at goal. Recent treatment changes are not in structured data, so they are not used.",
  },
  {
    id: "uacr-annual",
    code: 2,
    label: "Urine albumin-to-creatinine ratio (UACR)",
    evaluator: "interval",
    appliesWhen: "diabetes",
    measure: { kind: "lab", codes: ["UACR"] },
    maxIntervalDays: DAYS.year,
    dueSoonDays: 30,
    weight: 8,
    source:
      "ADA Standards of Care in Diabetes, section 11 (chronic kidney disease), recommendation 11.1a: at least annually, urinary albumin (for example UACR) " +
      "and eGFR in people with type 1 diabetes of 5 or more years and in everyone with type 2 diabetes. Numbered wording read in the 2024 text and the ADA 2025 summary.",
    note: "Diabetes type is not recorded, so the rule applies to every patient with diabetes, including type 1 of under 5 years where it is not yet required.",
  },
  {
    id: "egfr-annual",
    code: 3,
    label: "Kidney function (creatinine and eGFR)",
    evaluator: "interval",
    appliesWhen: "diabetes",
    measure: { kind: "lab", codes: ["CREAT"] },
    maxIntervalDays: DAYS.year,
    dueSoonDays: 30,
    weight: 8,
    source: "ADA Standards of Care in Diabetes, section 11, recommendation 11.1a (see UACR). Established CKD needs 1 to 4 checks a year (11.1b); stage is not used here.",
  },
  {
    id: "lipids-annual",
    code: 4,
    label: "Lipid profile",
    evaluator: "interval",
    appliesWhen: "diabetes",
    measure: { kind: "lipidPanel" },
    maxIntervalDays: DAYS.year,
    dueSoonDays: 30,
    weight: 5,
    source:
      "ADA Standards of Care in Diabetes 2026, section 10, recommendations 10.16 (diabetes: at diagnosis, at the initial evaluation, then annually or more often if indicated) " +
      "and 10.17 (on lipid-lowering treatment: annually after the first checks); these are 10.17 and 10.18 in the 2025 edition.",
    note: "A lipid profile here means an LDL result, or total cholesterol with HDL, on one day. Whether the patient takes a statin is not read from the record.",
  },
  {
    id: "bp-measured",
    code: 5,
    label: "Blood pressure reading",
    evaluator: "interval",
    appliesWhen: "diabetes",
    measure: { kind: "bp" },
    maxIntervalDays: DAYS.sixMonths,
    dueSoonDays: 30,
    weight: 5,
    source:
      "ADA Standards of Care in Diabetes, recommendation 10.1 (same in the 2025 and 2026 editions): \"Blood pressure should be measured at every routine clinical visit, " +
      "or at least every 6 months.\"",
    note: "Vitals are not linked to visits, so the 6-month cap of recommendation 10.1 is applied as the longest gap between readings (the 'every visit' part cannot be checked). No rule is applied to adults without diabetes because none was verified.",
  },
  {
    id: "bp-uncontrolled",
    code: 6,
    label: "Blood pressure above 140/90 at two readings in a row",
    evaluator: "bpControl",
    appliesWhen: "hasBpReadings",
    measure: { kind: "bp" },
    weight: 12,
    source:
      "The ACC/AHA 2017 stage 2 cut-off of 140/90 mmHg, the same one the risk module's guideline check uses. ADA 2025 and 2026 recommendation 10.4 targets under 130/80 mmHg and recommendation 10.6 starts " +
      "pharmacotherapy at a confirmed office blood pressure of 130/80 or more, so the 140/90 two-reading rule is a deliberately lenient signal, not the ADA target.",
    note: "A lenient screen: a patient can be above the ADA target of 130/80 and still not be flagged here.",
  },
  {
    id: "egfr-declining-recheck",
    code: 7,
    label: "Kidney function recheck while eGFR is falling",
    evaluator: "interval",
    appliesWhen: "egfrFallingWithoutDiabetes",
    measure: { kind: "lab", codes: ["CREAT"] },
    maxIntervalDays: DAYS.year,
    dueSoonDays: 30,
    weight: 12,
    stageIntervals: [
      { whenEgfrBelow: 30, maxIntervalDays: DAYS.threeMonths },
      { whenEgfrBelow: 45, maxIntervalDays: DAYS.sixMonths },
    ],
    source:
      "KDIGO 2024 CKD guideline, Figure 13 (monitoring frequency by GFR and albuminuria category) and Practice Points 2.1.1 (assess albuminuria and GFR at least annually in people with CKD) " +
      "and 2.1.2 (more often for higher risk). Figure 13 gives, per year, G1 and G2: 1, 1, 3 (A1, A2, A3); G3a: 1, 2, 3; G3b: 2, 3, 3; G4: 3, 3, 4 or more; G5: 4 or more. " +
      "Used here as the minimum for the GFR category, albuminuria not considered: every 365 days at an eGFR of 45 or more, 183 days from 30 to under 45, 91 days under 30. " +
      "ADA Standards of Care in Diabetes 2026 recommendation 11.12a says to refer when urinary albumin is rapidly increasing and/or eGFR is rapidly decreasing and/or eGFR is under 30 (11.9 in the 2025 edition).",
    note: "Patients with diabetes are covered by the annual kidney function rule, so this rule is only for patients without a diabetes signal. The 365-day base is the interval for an eGFR of 45 or more; a clinic override changes the base, and the shorter KDIGO stage intervals still apply below it.",
  },
];

module.exports = { CARE_GAP_RULES, DAYS, SEARCHED_YEARS };
