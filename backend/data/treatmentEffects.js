/**
 * Average effects of the guideline regimens, from published trials and reviews, used to compare regimens side by side.
 *
 * READ BEFORE EDITING OR RELYING ON THIS FILE
 *  - These are POPULATION AVERAGES from trial populations. They are not a prediction for one patient and they have not been reviewed by a clinician.
 *  - Only numbers that were read in a source are here. Where no number could be verified the entry has `unknownReason` and NO estimate: the app then shows
 *    "no verified estimate", never a guess. Do not fill a gap from memory.
 *  - Every source says what was and was not checked (`verification`). All of them were read through a summarising tool, not as page images, so a table
 *    value should be re-checked against the paper before any clinical use.
 *  - Keys are `<guideline id>/<regimen id>` from data/treatmentGuidelines.js. A regimen added to the library later has no entry and so shows no estimate.
 *
 * Shape of an estimate
 *   source  key of SOURCES            basis  what the number was measured on (monotherapy, add-on to metformin, ...)
 *   hba1c   { mean, best, worst }     change in HbA1c, percentage points (negative = lower). best / worst are the ends of the published interval;
 *                                     `approximate: true` means the source gave only a rounded average with no interval.
 *   bp      { systolic, diastolic }   change in blood pressure, mmHg (negative = lower)
 *   ldlPercent { min, max }           percent fall in LDL cholesterol; max null means "at least min"
 *   caveats  what the source itself says limits the number
 *   verifiedFor  the exact drugs and doses ("Name dose") the number applies to. A regimen whose drugs differ (a library edit that keeps the id)
 *                gets NO estimate: the number was not measured on it.
 *   isBand   true when the figure is a guideline's definition (statin intensity) rather than a trial result
 */

const SOURCES = {
  sherifali2010: {
    name: "Sherifali et al., Diabetes Care 2010;33:1859-1864 (meta-analysis of 61 trials)",
    url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC2909079",
    population: "Adults with type 2 diabetes, mostly newly diagnosed (median diabetes duration 5.2 years); single-drug trials; results varied widely between trials (heterogeneity up to 90%).",
    verification: "Full text read through a summarising tool. 'About 1 point' for metformin comes from the results text and Figure 2 and has no interval; the figure was not re-checked against the page image.",
  },
  mearns2015: {
    name: "Mearns et al., PLoS One 2015;10:e0125879, Table 2 (network meta-analysis of 62 add-on trials)",
    url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC4412636",
    population: "Adults already taking metformin with a second drug added; average trial length 29 weeks; average starting HbA1c 8.0%. Funded by a drug company (Boehringer Ingelheim).",
    verification: "Full text read through a summarising tool; the Table 2 values (difference against placebo with 95% interval) were not re-checked against the page image.",
  },
  law2009: {
    name: "Law et al., BMJ 2009;338:b1665 (147 trials), with Law et al., BMJ 2003;326:1427",
    url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC2684577",
    population: "Adults in trials of blood-pressure-lowering drugs; average pressure before treatment about 154/97; one drug at standard dose, the five main classes (ACE inhibitor, ARB, calcium channel blocker, thiazide, beta-blocker) lowered it by similar amounts.",
    verification: "The 2009 full text was read through a summarising tool; the 2003 paper was available as an abstract only. The per-class table could not be read, so only the value shared by the classes is used.",
  },
  aha2018: {
    name: "Grundy et al., 2018 AHA/ACC Guideline on the Management of Blood Cholesterol, Circulation 2019;139:e1082, section 3.1.1",
    url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC7403606",
    population: "The guideline's own definition of statin intensity: high intensity lowers LDL cholesterol by 50% or more, moderate intensity by 30% to 49%. The guideline says response varies between people.",
    verification: "The intensity bands were read in the guideline text. The table that lists which drug and dose is high or moderate intensity is an image and could not be re-read here.",
  },
  ctt2010: {
    name: "Cholesterol Treatment Trialists' Collaboration, Lancet 2010;376:1670-1681",
    url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC2988224",
    population: "Statin trials in about 170,000 people. Each 1.0 mmol/L (about 38.7 mg/dL) lower LDL cholesterol gave a rate ratio of 0.78 (0.76 to 0.80) for major vascular events, whatever the starting LDL.",
    verification: "Abstract and results read through a summarising tool; statin-based trials only, so it says nothing about other LDL-lowering drugs.",
  },
  bplttc2021: {
    name: "Blood Pressure Lowering Treatment Trialists' Collaboration, Lancet 2021;397:1625-1636",
    url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC8102467",
    population: "48 trials, 344,716 people. Each 5 mmHg lower systolic pressure gave a hazard ratio of 0.91 (0.89 to 0.94) for major cardiovascular events in people without cardiovascular disease (0.89 in people with it), whatever the drug class or starting pressure.",
    verification: "Full text read through a summarising tool; the figure for people without prior cardiovascular disease is used, which is the more cautious of the two.",
  },
};

// Relative reduction in events per unit of lowering. Used to turn a projected fall into "about X% fewer events".
const EVENT_EFFECTS = {
  ldlPerMmol: { ratio: 0.78, interval: [0.76, 0.8], per: "1 mmol/L lower LDL cholesterol", what: "major vascular events", source: "ctt2010" },
  sbpPer5mmHg: { ratio: 0.91, interval: [0.89, 0.94], per: "5 mmHg lower systolic pressure", what: "major cardiovascular events", source: "bplttc2021" },
};

const MG_DL_PER_MMOL_L_LDL = 38.67;

const DIABETES_CAVEATS = [
  "A population average: an individual patient's response can be much larger or smaller.",
  "Only the HbA1c change is estimated, not weight, low-sugar episodes, heart or kidney benefit, or cost, which also decide the choice.",
];
const BP_SHARED_CAVEATS = [
  "A population average: an individual patient's response can be much larger or smaller.",
  "The five main drug classes were found to lower pressure by similar amounts; the per-class values could not be verified, so one shared value is used.",
  "The source's 'standard dose' may not match this guideline's starting dose for each drug, and the fall is reported to be larger when the starting pressure is higher.",
];
const STATIN_CAVEATS = [
  "A population average: an individual patient's response can be much larger or smaller.",
  "The intensity band is the guideline's definition. That this guideline's atorvastatin dose falls in that band follows the guideline's drug table, which could not be re-read here.",
];

const bpEffect = (verifiedFor) => ({
  estimate: {
    source: "law2009",
    basis: "one drug at standard dose, any of the five main classes",
    bp: { systolic: -9.1, diastolic: -5.5 },
    verifiedFor,
    caveats: BP_SHARED_CAVEATS,
  },
});

const TREATMENT_EFFECTS = {
  "type2-diabetes/metformin-first-line": {
    estimate: {
      source: "sherifali2010",
      basis: "metformin on its own (monotherapy), up to 1,500 mg a day",
      hba1c: { mean: -1.0, approximate: true },
      verifiedFor: ["Metformin 500 mg"],
      caveats: [...DIABETES_CAVEATS, "About 1 point is a rounded figure with no published interval, and trial results varied widely."],
    },
  },
  "type2-diabetes/sglt2-add-on": {
    estimate: {
      source: "mearns2015",
      basis: "empagliflozin added to metformin, compared with placebo added to metformin",
      hba1c: { mean: -0.69, best: -0.81, worst: -0.57 },
      verifiedFor: ["Empagliflozin 10 mg"],
      caveats: [...DIABETES_CAVEATS, "The glucose-lowering effect of this class is smaller when kidney function is lower (ADA/EASD 2022 consensus)."],
    },
  },
  "type2-diabetes/sulfonylurea-alternative": {
    estimate: {
      source: "mearns2015",
      basis: "gliclazide added to metformin, compared with placebo added to metformin (the source does not separate modified-release gliclazide)",
      hba1c: { mean: -0.7, best: -0.85, worst: -0.56 },
      verifiedFor: ["Gliclazide MR 30 mg"],
      caveats: [...DIABETES_CAVEATS, "Sulfonylurea effect tends to fade over years (ADA/EASD 2022 consensus)."],
    },
  },
  "hypertension/acei-or-arb": bpEffect(["Lisinopril 10 mg"]),
  "hypertension/ccb": bpEffect(["Amlodipine 5 mg"]),
  "hypertension/thiazide-like": bpEffect(["Chlorthalidone 12.5 mg"]),
  "hypertension/dual-start": {
    unknownReason:
      "No average effect for this two-drug combination could be verified. The sources say the effects of different drug classes add up, but the combination values could not be read, so no number is shown.",
  },
  "dyslipidaemia/statin-high": {
    estimate: {
      source: "aha2018",
      basis: "high-intensity statin (the guideline's band: LDL cholesterol lowered by 50% or more)",
      ldlPercent: { min: 50, max: null },
      isBand: true,
      verifiedFor: ["Atorvastatin 40 mg"],
      caveats: STATIN_CAVEATS,
    },
  },
  "dyslipidaemia/statin-moderate": {
    estimate: {
      source: "aha2018",
      basis: "moderate-intensity statin (the guideline's band: LDL cholesterol lowered by 30% to 49%)",
      ldlPercent: { min: 30, max: 49 },
      isBand: true,
      verifiedFor: ["Atorvastatin 20 mg"],
      caveats: STATIN_CAVEATS,
    },
  },
};

module.exports = { TREATMENT_EFFECTS, SOURCES, EVENT_EFFECTS, MG_DL_PER_MMOL_L_LDL };
