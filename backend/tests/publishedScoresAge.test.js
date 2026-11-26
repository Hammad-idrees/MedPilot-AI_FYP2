const { computePublishedScores, withInputAges, STALE_AFTER_DAYS } = require("../utils/publishedScores");
const { buildConditions } = require("../utils/riskReport");

const NOW = new Date("2026-11-26T12:00:00Z");
const daysAgo = (n) => new Date(NOW.getTime() - n * 86_400_000);

// A man of 60 with a kidney score that applies: creatinine 2.5, UACR 300, a full risk profile and a blood pressure reading.
const VALUES = {
  age: 60,
  sex: "MALE",
  waistCm: 102,
  physicalActivity: "SEDENTARY",
  familyHistoryDiabetes: "BOTH_PARENTS",
  smokingStatus: "NEVER",
  onBpTreatment: false,
  hasDiabetes: false,
  creatinine: 2.5,
  uacr: 300,
  totalCholesterol: 200,
  hdl: 45,
  systolicBp: 130,
};

const scoresWith = (dates, profileDate = null) => withInputAges(computePublishedScores(VALUES), { dates, profileDate }, NOW);
const byId = (scores, id) => scores.find((s) => s.id === id);

describe("published scores flag old inputs", () => {
  test("the threshold is the one the guideline cards use", () => {
    expect(STALE_AFTER_DAYS).toBe(365);
    expect(require("../services/riskAssessmentService.js")).toBeDefined();
  });

  test("fresh inputs: dated, not stale, oldest date is the oldest input", () => {
    const kfre = byId(scoresWith({ creatinine: daysAgo(10), uacr: daysAgo(40), totalCholesterol: daysAgo(5), hdl: daysAgo(5), systolicBp: daysAgo(2) }), "kfre");
    expect(kfre.stale).toBe(false);
    expect(kfre.staleInputs).toEqual([]);
    expect(kfre.staleNote).toBeNull();
    expect(Object.keys(kfre.inputDates).sort()).toEqual(["creatinine", "uacr"]);
    expect(kfre.inputDates.uacr).toMatchObject({ source: "lab", ageDays: 40, stale: false });
    expect(kfre.oldestInputDate).toBe(daysAgo(40).toISOString());
  });

  test("one old lab makes the score stale and names that input, with its date and age", () => {
    const kfre = byId(scoresWith({ creatinine: daysAgo(10), uacr: daysAgo(500) }), "kfre");
    expect(kfre.stale).toBe(true);
    expect(kfre.staleInputs).toEqual([{ name: "uacr", label: "Urine albumin-to-creatinine ratio", date: daysAgo(500).toISOString(), ageDays: 500 }]);
    expect(kfre.staleNote).toMatch(/urine albumin-to-creatinine ratio from 2025-07-14 \(500 days old\)/);
    expect(kfre.staleNote).toMatch(/recompute this score with a fresh result/);
    expect(kfre.oldestInputDate).toBe(daysAgo(500).toISOString());
    // the value is kept
    expect(kfre.status).toBe("ok");
    expect(kfre.value).toBe(byId(computePublishedScores(VALUES), "kfre").value);
  });

  test("exactly 365 days old is current, 366 is stale (same rule as the guideline cards)", () => {
    expect(byId(scoresWith({ creatinine: daysAgo(365), uacr: daysAgo(1) }), "kfre").stale).toBe(false);
    expect(byId(scoresWith({ creatinine: daysAgo(366), uacr: daysAgo(1) }), "kfre").stale).toBe(true);
  });

  test("a blood pressure reading is a dated vital and counts too", () => {
    const pce = byId(scoresWith({ totalCholesterol: daysAgo(10), hdl: daysAgo(10), systolicBp: daysAgo(400) }), "pce");
    expect(pce.stale).toBe(true);
    expect(pce.inputDates.systolicBp).toMatchObject({ source: "vitals", stale: true });
    expect(pce.staleInputs.map((i) => i.name)).toEqual(["systolicBp"]);
  });

  test("undated inputs (typed by the clinician, or age and sex) are current: never stale, no date", () => {
    const kfre = byId(scoresWith({ creatinine: null, uacr: daysAgo(3) }), "kfre");
    expect(kfre.stale).toBe(false);
    expect(Object.keys(kfre.inputDates)).toEqual(["uacr"]);
    const none = byId(scoresWith({}), "kfre");
    expect(none).toMatchObject({ stale: false, inputDates: {}, oldestInputDate: null, staleNote: null });
  });

  test("mixed: a typed creatinine beside an old UACR is stale because of the UACR only", () => {
    const kfre = byId(scoresWith({ creatinine: null, uacr: daysAgo(700) }), "kfre");
    expect(kfre.stale).toBe(true);
    expect(kfre.staleInputs.map((i) => i.name)).toEqual(["uacr"]);
    expect(kfre.oldestInputDate).toBe(daysAgo(700).toISOString());
  });

  test("several old inputs are all named, and the oldest date is reported", () => {
    const pce = byId(scoresWith({ totalCholesterol: daysAgo(800), hdl: daysAgo(900), systolicBp: daysAgo(10) }), "pce");
    expect(pce.staleInputs.map((i) => i.name)).toEqual(["totalCholesterol", "hdl"]);
    expect(pce.oldestInputDate).toBe(daysAgo(900).toISOString());
    expect(pce.staleNote).toMatch(/total cholesterol/);
    expect(pce.staleNote).toMatch(/hdl cholesterol/);
  });

  test("an old risk profile is shown with its date but never makes a score stale", () => {
    const idrs = byId(scoresWith({}, daysAgo(900)), "idrs");
    expect(idrs.stale).toBe(false);
    expect(idrs.inputDates.waistCm).toMatchObject({ source: "profile", ageDays: 900, stale: false });
    expect(idrs.oldestInputDate).toBeNull();
  });

  test("a score that did not run (missing input or not applicable) carries the same fields and keeps its status", () => {
    const missing = withInputAges(computePublishedScores({ ...VALUES, uacr: null }), { dates: { creatinine: daysAgo(500) } }, NOW);
    const kfre = byId(missing, "kfre");
    expect(kfre).toMatchObject({ status: "insufficient_data", value: null, stale: true });
    expect(kfre.missingInputs.map((m) => m.name)).toEqual(["uacr"]);
  });

  test("a stale score keeps its place in the more-severe-wins merge, and the condition card says it is old", () => {
    const scores = scoresWith({ creatinine: daysAgo(10), uacr: daysAgo(500) });
    expect(byId(scores, "kfre").level).toBe("high");
    const kidney = buildConditions({ guidelines: { kidney: { status: "Normal", category: "low", detail: "d" } }, publishedScores: scores }).find((c) => c.key === "kidney");
    expect(kidney.category).toBe("high");
    expect(kidney.publishedScore).toMatchObject({ id: "kfre", category: "high", stale: true });
    expect(kidney.publishedScore.staleNote).toMatch(/500 days old/);
    expect(kidney.summary).toMatch(/Based on an old result/);

    const fresh = scoresWith({ creatinine: daysAgo(10), uacr: daysAgo(10) });
    const freshKidney = buildConditions({ guidelines: { kidney: { status: "Normal", category: "low", detail: "d" } }, publishedScores: fresh }).find((c) => c.key === "kidney");
    expect(freshKidney.publishedScore.stale).toBeUndefined();
    expect(freshKidney.summary).not.toMatch(/old result/);
  });

  test("the inputs are not changed", () => {
    const input = computePublishedScores(VALUES);
    const frozen = JSON.stringify(input);
    withInputAges(input, { dates: { creatinine: daysAgo(900) } }, NOW);
    expect(JSON.stringify(input)).toBe(frozen);
  });
});
