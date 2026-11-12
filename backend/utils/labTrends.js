// Trends: what a single latest value cannot show. Each rule looks at one test's history (oldest first) and
// fires on a change that matters: platelets falling in dengue, creatinine rising (acute kidney injury),
// haemoglobin dropping, and so on. Like the pattern rules, these are prompts for the clinician, curated from
// the cited sources and not clinically reviewed. No language model is involved.
//
// Each rule: { id, title, test, urgency(change), when(series, related) -> change | null, rationale, suggestedTests, basis, tone }
//   series   the test's results, oldest first: [{ value, unit, reportDate, ... }]
//   change   { from, to, fromDate, toDate, days, text } describing what moved
//   tone     "concern" (worsening) or "improving" (a good trend worth seeing)

const DAY_MS = 24 * 60 * 60 * 1000;
const urgent = "urgent";
const soon = "soon";
const routine = "routine";

const days = (a, b) => (new Date(b.reportDate) - new Date(a.reportDate)) / DAY_MS;
const pct = (from, to) => Math.round(((to - from) / from) * 100);
const fmt = (v) => (Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100));
const signed = (n) => (n > 0 ? `+${n}` : String(n));
const span = (d) => (d < 1 ? "within a day" : `over ${Math.round(d)} day${Math.round(d) === 1 ? "" : "s"}`);

/** The results within `windowDays` before the latest one (the latest included), oldest first. */
const recent = (series, windowDays) => {
  const last = series[series.length - 1];
  return series.filter((r) => days(r, last) <= windowDays);
};

function change(from, to, label, unit) {
  const d = days(from, to);
  return {
    from: from.value,
    to: to.value,
    fromDate: from.reportDate,
    toDate: to.reportDate,
    days: Math.round(d * 10) / 10,
    text: `${label} ${to.value < from.value ? "fell" : "rose"} from ${fmt(from.value)} to ${fmt(to.value)} ${unit || ""} ${span(d)} (${signed(pct(from.value, to.value))}%)`
      .replace(/\s+/g, " ")
      .trim(),
  };
}

const TREND_RULES = [
  {
    id: "falling-platelets",
    test: "PLT",
    title: "Falling platelet count",
    tone: "concern",
    // a fall of a quarter or more from the highest value in the past week, ending below normal
    when: (series) => {
      const window = recent(series, 7);
      if (window.length < 2) return null;
      const last = window[window.length - 1];
      const peak = window.slice(0, -1).reduce((a, b) => (b.value > a.value ? b : a));
      if (last.value >= 150 || last.value > peak.value * 0.75) return null;
      return change(peak, last, "Platelets", last.unit);
    },
    urgency: (c) => (c.to < 100 || c.to <= c.from * 0.6 ? urgent : soon),
    suggestedTests: [
      "Repeat full blood count with haematocrit in 12-24 hours",
      "Look for bleeding: gums, nose, skin, stool, urine",
      "In fever: dengue NS1/IgM; watch for the warning signs of the critical phase",
      "Review heparin and other drugs that lower platelets; consider sepsis and DIC (PT, APTT, D-dimer)",
    ],
    rationale:
      "A falling count matters more than one low value. In dengue a fall with a rising haematocrit marks the critical phase (plasma leakage); outside dengue think of sepsis, DIC, drugs and immune causes.",
    basis: "WHO Handbook for clinical management of dengue 2012",
  },
  {
    id: "dengue-leak",
    test: "HCT",
    title: "Rising haematocrit with falling platelets (possible plasma leakage)",
    tone: "concern",
    when: (series, related) => {
      const window = recent(series, 7);
      if (window.length < 2) return null;
      const last = window[window.length - 1];
      const low = window.slice(0, -1).reduce((a, b) => (b.value < a.value ? b : a));
      if (last.value < low.value * 1.2) return null;
      const plt = related.PLT ? recent(related.PLT, 7) : [];
      if (plt.length < 2 || plt[plt.length - 1].value >= plt[0].value) return null;
      return change(low, last, "Haematocrit", last.unit);
    },
    urgency: () => urgent,
    suggestedTests: ["Same-day review: blood pressure, pulse, urine output, abdominal pain", "Repeat haematocrit and platelets every 6-12 hours", "Admit for monitored fluids if warning signs are present"],
    rationale:
      "A rise in haematocrit of 20% or more while platelets fall is the classic sign of plasma leakage in dengue, which precedes shock.",
    basis: "WHO Dengue: guidelines for diagnosis, treatment, prevention and control 2009",
  },
  {
    id: "rising-creatinine",
    test: "CREAT",
    title: "Rising creatinine (possible acute kidney injury)",
    tone: "concern",
    // KDIGO: a rise of 0.3 mg/dL within 48 hours, or to 1.5 times the lowest value of the past 7 days
    when: (series) => {
      const last = series[series.length - 1];
      const twoDays = recent(series, 2).slice(0, -1);
      const week = recent(series, 7).slice(0, -1);
      const base48 = twoDays.length ? twoDays.reduce((a, b) => (b.value < a.value ? b : a)) : null;
      const base7 = week.length ? week.reduce((a, b) => (b.value < a.value ? b : a)) : null;
      if (base48 && last.value - base48.value >= 0.3) return change(base48, last, "Creatinine", last.unit);
      if (base7 && last.value >= base7.value * 1.5) return change(base7, last, "Creatinine", last.unit);
      return null;
    },
    urgency: () => urgent,
    suggestedTests: [
      "Repeat creatinine and potassium within 24 hours; urine output",
      "Stop or review nephrotoxic drugs (NSAIDs, ACE inhibitors/ARBs, diuretics, metformin, aminoglycosides)",
      "Assess fluid status; urine dipstick; kidney ultrasound if the cause is unclear",
    ],
    rationale: "These rises meet the KDIGO definition of acute kidney injury, which is common, often drug-related and reversible if acted on early.",
    basis: "KDIGO Clinical Practice Guideline for Acute Kidney Injury 2012",
  },
  {
    id: "falling-haemoglobin",
    test: "HB",
    title: "Falling haemoglobin",
    tone: "concern",
    when: (series) => {
      const window = recent(series, 30);
      if (window.length < 2) return null;
      const last = window[window.length - 1];
      const peak = window.slice(0, -1).reduce((a, b) => (b.value > a.value ? b : a));
      return peak.value - last.value >= 2 ? change(peak, last, "Haemoglobin", last.unit) : null;
    },
    urgency: (c) => (c.to < 8 ? urgent : soon),
    suggestedTests: ["Look for bleeding: black stools, vomiting blood, heavy periods; review anticoagulants and NSAIDs", "Reticulocyte count, blood film, ferritin", "Haemolysis screen (LDH, bilirubin) if no bleeding is found"],
    rationale: "A fall of 2 g/dL or more within a month needs a cause: bleeding (often gastrointestinal) or haemolysis.",
    basis: "Standard clinical practice",
  },
  {
    id: "rising-potassium",
    test: "K",
    title: "Rising potassium",
    tone: "concern",
    when: (series) => {
      const window = recent(series, 7);
      if (window.length < 2) return null;
      const last = window[window.length - 1];
      const low = window.slice(0, -1).reduce((a, b) => (b.value < a.value ? b : a));
      return last.value > 5.0 && last.value - low.value >= 0.8 ? change(low, last, "Potassium", last.unit) : null;
    },
    urgency: (c) => (c.to >= 6 ? urgent : soon),
    suggestedTests: ["ECG if 6.0 or above", "Repeat to exclude a haemolysed sample", "Review ACE inhibitors/ARBs, spironolactone, potassium supplements, NSAIDs and trimethoprim; check creatinine"],
    rationale: "A rising potassium, especially with worsening kidney function or new drugs, can cause dangerous heart rhythms.",
    basis: "UK Kidney Association clinical practice guideline: treatment of acute hyperkalaemia 2020",
  },
  {
    id: "rising-alt",
    test: "ALT",
    title: "Rising ALT (liver enzymes)",
    tone: "concern",
    when: (series) => {
      const window = recent(series, 30);
      if (window.length < 2) return null;
      const last = window[window.length - 1];
      const low = window.slice(0, -1).reduce((a, b) => (b.value < a.value ? b : a));
      return last.flag !== "NORMAL" && last.value >= low.value * 2 ? change(low, last, "ALT", last.unit) : null;
    },
    urgency: (c) => (c.to >= 280 ? urgent : soon),
    suggestedTests: [
      "Review recent drugs: antituberculosis drugs, statins, antibiotics, paracetamol, herbal remedies",
      "Hepatitis A, B, C and E serology; bilirubin and INR",
      "Liver ultrasound",
    ],
    rationale: "ALT doubling within a month suggests active liver injury; drug-induced liver injury (especially TB treatment) and viral hepatitis are common causes in Pakistan.",
    basis: "ACG Clinical Guideline: Evaluation of Abnormal Liver Chemistries 2017",
  },
  {
    id: "hba1c-worsening",
    test: "HBA1C",
    title: "HbA1c rising (diabetes control worsening)",
    tone: "concern",
    when: (series) => {
      if (series.length < 2) return null;
      const last = series[series.length - 1];
      const prev = series[series.length - 2];
      return days(prev, last) >= 60 && last.value - prev.value >= 0.5 && last.value >= 6.5 ? change(prev, last, "HbA1c", last.unit) : null;
    },
    urgency: () => routine,
    suggestedTests: ["Review adherence, diet and recent illness", "Step up treatment (see the type 2 diabetes guideline)", "Repeat in 3 months"],
    rationale: "A rise of 0.5% or more over at least 2 months is a meaningful worsening in glucose control.",
    basis: "American Diabetes Association Standards of Care in Diabetes 2024",
  },
  {
    id: "hba1c-improving",
    test: "HBA1C",
    title: "HbA1c falling (diabetes control improving)",
    tone: "improving",
    when: (series) => {
      if (series.length < 2) return null;
      const last = series[series.length - 1];
      const prev = series[series.length - 2];
      return days(prev, last) >= 60 && prev.value - last.value >= 0.5 ? change(prev, last, "HbA1c", last.unit) : null;
    },
    urgency: () => routine,
    suggestedTests: ["Continue current treatment", "Watch for hypoglycaemia if on a sulfonylurea or insulin", "Repeat in 3-6 months"],
    rationale: "A fall of 0.5% or more over at least 2 months shows treatment is working.",
    basis: "American Diabetes Association Standards of Care in Diabetes 2024",
  },
];

const URGENCY_ORDER = { urgent: 0, soon: 1, routine: 2 };

/**
 * @param {Array<{testCode, testName, value, unit, flag, reportDate, id}>} history results of any age, any order
 * @returns trends that fired, most urgent first, each with its series for drawing
 */
function findTrends(history) {
  const byTest = {};
  for (const r of history) {
    if (!Number.isFinite(r.value)) continue;
    (byTest[r.testCode] ??= []).push(r);
  }
  for (const list of Object.values(byTest)) {
    list.sort((a, b) => new Date(a.reportDate) - new Date(b.reportDate) || (a.id ?? 0) - (b.id ?? 0));
  }

  const trends = [];
  for (const rule of TREND_RULES) {
    const series = byTest[rule.test];
    if (!series || series.length < 2) continue;
    const found = rule.when(series, byTest);
    if (!found) continue;
    const last = series[series.length - 1];
    trends.push({
      id: rule.id,
      title: rule.title,
      tone: rule.tone,
      urgency: rule.urgency(found),
      testCode: rule.test,
      testName: last.testName,
      unit: last.unit,
      change: found,
      // the last 8 points are enough to see the shape
      series: series.slice(-8).map((r) => ({ value: r.value, reportDate: r.reportDate, flag: r.flag })),
      refLow: last.refLow ?? null,
      refHigh: last.refHigh ?? null,
      suggestedTests: rule.suggestedTests,
      rationale: rule.rationale,
      basis: rule.basis,
    });
  }
  return trends.sort((a, b) => URGENCY_ORDER[a.urgency] - URGENCY_ORDER[b.urgency]);
}

module.exports = { findTrends, TREND_RULES };
