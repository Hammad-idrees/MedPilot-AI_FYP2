const fs = require("fs");
const path = require("path");
const nbt = require("../utils/nextBestTest");
const { MEASURABLE_INPUTS } = require("../data/nextBestTestInputs");

const NOW = new Date("2026-11-24T00:00:00Z");
const daysAgo = (n) => new Date(NOW.getTime() - n * 86_400_000).toISOString();

const ok = (condition, imputed = []) => ({ condition, status: "ok", imputedInputs: imputed.map((feature) => ({ feature, label: feature, estimate: 1 })) });
const insufficient = (condition) => ({ condition, status: "insufficient_data" });
const fullFeatures = { age: 60, sex: "MALE", systolicBp: 130, diastolicBp: 80, bmi: 28, glucose: 100, totalCholesterol: 190, creatinine: 1, urea: 15, sodium: 140, potassium: 4, hemoglobin: 14 };

describe("plausible ranges", () => {
  // The ranges are the 5th and 95th percentiles of the NHANES file the models were cross-checked on. This keeps the numbers tied to it.
  const csv = fs.readFileSync(path.join(__dirname, "../../ai-engine/data/nhanes/nhanes_adults.csv"), "utf8").trim().split(/\r?\n/);
  const columns = csv[0].split(",");
  const quantile = (values, p) => {
    const sorted = [...values].sort((a, b) => a - b);
    const at = (sorted.length - 1) * p;
    const lo = Math.floor(at);
    return sorted[lo] + (sorted[Math.ceil(at)] - sorted[lo]) * (at - lo);
  };
  const column = (name) => csv.slice(1).map((line) => parseFloat(line.split(",")[columns.indexOf(name)])).filter(Number.isFinite);
  const source = { glucose: "fastingGlucose" };

  test.each(Object.keys(MEASURABLE_INPUTS))("%s range is the 5th to 95th percentile, rounded", (key) => {
    const values = column(source[key] ?? key);
    const [low, high] = MEASURABLE_INPUTS[key].range;
    const tolerance = (high - low) * 0.05 + 0.5;
    expect(Math.abs(quantile(values, 0.05) - low)).toBeLessThanOrEqual(tolerance);
    expect(Math.abs(quantile(values, 0.95) - high)).toBeLessThanOrEqual(tolerance);
  });
});

describe("modelItems", () => {
  test("an input the model estimated is listed with the models that estimated it", () => {
    const features = { ...fullFeatures };
    delete features.urea;
    const items = nbt.modelItems({ features, provenance: {}, engineResults: [ok("diabetes"), ok("kidney", ["urea"])], now: NOW });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ key: "urea", kind: "model", missing: true });
    expect(items[0].blocks).toEqual([{ id: "kidney", name: "Chronic kidney disease model", effect: "estimated" }]);
  });

  test("a model that could not run names what it lacks as not calculated", () => {
    const features = { age: 50, sex: "MALE", systolicBp: 120 };
    const items = nbt.modelItems({ features, provenance: {}, engineResults: [insufficient("kidney")], now: NOW });
    expect(items.map((i) => i.key).sort()).toEqual(["creatinine", "diastolicBp", "glucose", "hemoglobin", "potassium", "sodium", "urea"]);
    expect(items.every((i) => i.blocks.every((b) => b.effect === "not_calculated"))).toBe(true);
  });

  test("without the model service the missing inputs are still named, with an unknown effect", () => {
    const items = nbt.modelItems({ features: { age: 50 }, provenance: {}, engineResults: null, now: NOW });
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((i) => i.blocks.every((b) => b.effect === "missing_input"))).toBe(true);
  });

  test("a result older than a year is stale, one from 364 days ago is not", () => {
    const provenance = { creatinine: { source: "lab", date: daysAgo(366) }, potassium: { source: "lab", date: daysAgo(364) } };
    const items = nbt.modelItems({ features: fullFeatures, provenance, engineResults: [ok("kidney")], now: NOW });
    expect(items.map((i) => i.key)).toEqual(["creatinine"]);
    expect(items[0].blocks.every((b) => b.effect === "stale")).toBe(true);
    expect(items[0].missing).toBe(false);
  });

  test("inputs a doctor cannot measure (age, sex, exertional angina) are never listed", () => {
    const items = nbt.modelItems({ features: {}, provenance: {}, engineResults: [insufficient("heart")], now: NOW });
    expect(items.map((i) => i.key).sort()).toEqual(["systolicBp", "totalCholesterol"]);
  });
});

describe("published and care-gap items, and merging", () => {
  const kfre = { id: "kfre", name: "KFRE", status: "insufficient_data", missingInputs: [{ name: "uacr", label: "UACR", where: "Add a UACR lab result (mg/g)" }] };
  const idrs = { id: "idrs", name: "IDRS", status: "insufficient_data", missingInputs: [{ name: "waistCm", label: "Waist circumference", where: "Risk profile" }] };
  const done = { id: "pce", name: "PCE", status: "ok", missingInputs: [] };

  test("only scores that could not be calculated produce items, with the profile or lab target", () => {
    const items = nbt.publishedItems([kfre, idrs, done]);
    expect(items.map((i) => [i.key, i.target])).toEqual([["uacr", "lab"], ["waistCm", "profile"]]);
  });

  test("two scores missing the same input give one item blocking both", () => {
    const second = { ...idrs, id: "pce", name: "PCE", missingInputs: [{ name: "uacr", label: "UACR", where: "x" }] };
    const items = nbt.publishedItems([kfre, second]);
    expect(items).toHaveLength(1);
    expect(items[0].blocks.map((b) => b.id)).toEqual(["kfre", "pce"]);
  });

  test("only overdue care gaps are listed", () => {
    const gaps = [
      { ruleId: "hba1c-monitoring", label: "HbA1c", status: "overdue", lastDone: daysAgo(400), why: "Last done long ago." },
      { ruleId: "lipids-annual", label: "Lipid profile", status: "due_soon", lastDone: daysAgo(350), why: "" },
      { ruleId: "bp-uncontrolled", label: "BP", status: "unknown", lastDone: null, why: "" },
    ];
    expect(nbt.careGapItems(gaps).map((i) => i.key)).toEqual(["gap:hba1c-monitoring"]);
  });

  test("an overdue UACR check is merged into the missing UACR input rather than listed twice", () => {
    const gap = nbt.careGapItems([{ ruleId: "uacr-annual", label: "UACR", status: "overdue", lastDone: null, why: "No UACR in 5 years." }]);
    const merged = nbt.mergeItems([nbt.publishedItems([kfre]), gap]);
    expect(merged).toHaveLength(1);
    expect(merged[0].kinds).toEqual(["published", "care_gap"]);
    expect(merged[0].blocks.map((b) => b.effect)).toEqual(["not_calculated", "overdue"]);
  });

  test("a care gap with no matching input stays on its own", () => {
    const gap = nbt.careGapItems([{ ruleId: "hba1c-monitoring", label: "HbA1c", status: "overdue", lastDone: null, why: "" }]);
    const merged = nbt.mergeItems([nbt.publishedItems([kfre]), gap]);
    expect(merged.map((i) => i.key).sort()).toEqual(["gap:hba1c-monitoring", "uacr"]);
  });
});

describe("selecting what to re-score", () => {
  const missingItem = (key, conditions) => ({ key, missing: true, blocks: conditions.map((c) => ({ id: c, name: c, effect: "estimated" })) });

  test("at most five inputs are re-scored, so the call count stays under the limit", () => {
    const items = Object.keys(MEASURABLE_INPUTS).map((k) => missingItem(k, ["kidney"]));
    expect(nbt.selectForTesting(items)).toHaveLength(5);
    expect(nbt.MAX_TESTED_INPUTS * 2 + 1).toBeLessThanOrEqual(nbt.MAX_ENGINE_CALLS);
    expect(nbt.testableKeys(items)).toHaveLength(Object.keys(MEASURABLE_INPUTS).length);
  });

  test("inputs used by more models come first, then alphabetical order", () => {
    const items = [missingItem("urea", ["kidney"]), missingItem("glucose", ["diabetes", "kidney"]), missingItem("bmi", ["diabetes"])];
    expect(nbt.selectForTesting(items)).toEqual(["glucose", "bmi", "urea"]);
  });

  test("inputs a model cannot run without are re-scored before inputs it only estimated", () => {
    const blocked = { key: "urea", missing: true, blocks: [{ id: "kidney", name: "k", effect: "not_calculated" }] };
    const estimated = missingItem("glucose", ["diabetes", "kidney"]);
    expect(nbt.selectForTesting([estimated, blocked])).toEqual(["urea", "glucose"]);
  });

  test("stale or non-model items are not re-scored", () => {
    const stale = { key: "sodium", missing: false, blocks: [{ id: "kidney", effect: "stale" }] };
    const published = { key: "waistCm", missing: true, blocks: [{ id: "idrs", effect: "not_calculated" }] };
    expect(nbt.selectForTesting([stale, published])).toEqual([]);
  });
});

describe("summariseSensitivity", () => {
  const item = { key: "urea", blocks: [{ id: "kidney", effect: "estimated" }] };
  const view = (category, probability) => ({ categories: { kidney: category }, probabilities: { kidney: probability } });

  test("could change the category when the low and high ends land in different bands", () => {
    const result = nbt.summariseSensitivity({ item, baseline: view("medium", 0.4), low: view("low", 0.1), high: view("high", 0.8) });
    expect(result.couldChangeCategory).toBe(true);
    expect(result.expectedRange.input).toEqual({ low: 7, high: 24, unit: "mg/dL" });
    expect(result.expectedRange.scores[0]).toMatchObject({ lowProbability: 0.1, highProbability: 0.8 });
  });

  test("cannot change the category when both ends and the current score share a band", () => {
    const result = nbt.summariseSensitivity({ item, baseline: view("low", 0.1), low: view("low", 0.08), high: view("low", 0.14) });
    expect(result.couldChangeCategory).toBe(false);
  });

  test("a guideline that already makes the shown category high keeps it high at both ends", () => {
    const result = nbt.summariseSensitivity({ item, baseline: view("high", 0.4), low: view("high", 0.1), high: view("high", 0.7) });
    expect(result.couldChangeCategory).toBe(false);
  });

  test("moving from a baseline band to a different one counts even when both ends agree", () => {
    const result = nbt.summariseSensitivity({ item, baseline: view("medium", 0.4), low: view("low", 0.1), high: view("low", 0.2) });
    expect(result.couldChangeCategory).toBe(true);
  });

  test("an unknown baseline (model could not run) does not count as a band by itself", () => {
    const same = nbt.summariseSensitivity({ item, baseline: view("unknown", null), low: view("low", 0.1), high: view("low", 0.2) });
    expect(same.couldChangeCategory).toBe(false);
    const differs = nbt.summariseSensitivity({ item, baseline: view("unknown", null), low: view("low", 0.1), high: view("high", 0.9) });
    expect(differs.couldChangeCategory).toBe(true);
  });
});

describe("rankItems", () => {
  const block = (effect, id = "kidney") => ({ id, name: id, effect });
  const make = (key, blocks, extra = {}) => ({ key, kind: "model", kinds: ["model"], label: key, blocks, couldChangeCategory: null, expectedRange: null, missing: true, lastMeasured: null, ...extra });

  test("unblocking comes first, then could-change, overdue care gaps, stale values, then the rest", () => {
    const ranked = nbt.rankItems([
      make("minor", [block("estimated")], { couldChangeCategory: false }),
      make("stale", [block("stale")], { missing: false, lastMeasured: daysAgo(500) }),
      make("gap", [block("overdue", "hba1c-monitoring")], { kind: "care_gap", gapWhy: "Overdue." }),
      make("could", [block("estimated")], { couldChangeCategory: true }),
      make("unblocks", [block("not_calculated", "kfre")], { kind: "published" }),
    ]);
    expect(ranked.map((i) => [i.rank, i.key, i.priority])).toEqual([
      [1, "unblocks", "unblocks"],
      [2, "could", "could_change"],
      [3, "gap", "overdue"],
      [4, "stale", "stale"],
      [5, "minor", "minor"],
    ]);
  });

  test("within a priority, more blocked results come first, then a wider score range, then name", () => {
    const wide = { input: { low: 1, high: 2, unit: "" }, basis: "x", scores: [{ label: "K", lowProbability: 0.1, highProbability: 0.9, couldChangeCategory: true }] };
    const narrow = { ...wide, scores: [{ label: "K", lowProbability: 0.4, highProbability: 0.5, couldChangeCategory: true }] };
    const ranked = nbt.rankItems([
      make("b-narrow", [block("estimated")], { couldChangeCategory: true, expectedRange: narrow }),
      make("a-two", [block("estimated"), block("estimated", "diabetes")], { couldChangeCategory: true, expectedRange: narrow }),
      make("c-wide", [block("estimated")], { couldChangeCategory: true, expectedRange: wide }),
    ]);
    expect(ranked.map((i) => i.key)).toEqual(["a-two", "c-wide", "b-narrow"]);
  });

  test("the explanation says what was blocked and how the score moved, without internal fields leaking", () => {
    const [item] = nbt.rankItems([
      make("urea", [block("estimated")], {
        couldChangeCategory: true,
        expectedRange: { input: { low: 7, high: 24, unit: "mg/dL" }, basis: "x", scores: [{ label: "Chronic kidney disease", lowProbability: 0.12, highProbability: 0.66, couldChangeCategory: true }] },
      }),
    ]);
    expect(item.why).toMatch(/estimated it from the other values/);
    expect(item.why).toMatch(/12% to 66% \(could change the category\)/);
    expect(item).not.toHaveProperty("missing");
    expect(item).not.toHaveProperty("mergeInto");
  });
});
