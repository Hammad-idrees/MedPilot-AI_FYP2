// Reference numbers in fixtures/riskMetricsReference.json were computed with scikit-learn and the ai-engine's
// risk_engine/metrics.py on the same synthetic data (80 patients, one tied prediction).
const ref = require("./fixtures/riskMetricsReference.json");
const {
  auroc,
  brier,
  calibrationIntercept,
  calibrationLine,
  fitAdjustment,
  applyAdjustment,
  bootstrapInterval,
  reliabilityBins,
  crossValidateAdjustment,
  reportable,
  makeRng,
  sigmoid,
  logit,
} = require("../utils/riskMetrics");

describe("riskMetrics against scikit-learn", () => {
  test("AUROC with a tied prediction matches roc_auc_score", () => {
    expect(auroc(ref.y, ref.p)).toBeCloseTo(ref.auroc, 10);
  });

  test("Brier score matches brier_score_loss", () => {
    expect(brier(ref.y, ref.p)).toBeCloseTo(ref.brier, 10);
  });

  test("calibration intercept (slope fixed at 1) matches the ai-engine definition", () => {
    expect(calibrationIntercept(ref.y, ref.p)).toBeCloseTo(ref.intercept, 5);
  });

  test("calibration slope and intercept match an unpenalised logistic regression", () => {
    const line = calibrationLine(ref.y, ref.p);
    expect(line.slope).toBeCloseTo(ref.line[1], 4);
    expect(line.intercept).toBeCloseTo(ref.line[0], 3);
  });

  test("AUROC is null with one class and 0.5 for a constant prediction", () => {
    expect(auroc([1, 1, 1], [0.2, 0.3, 0.4])).toBeNull();
    expect(auroc([0, 1, 0, 1], [0.5, 0.5, 0.5, 0.5])).toBe(0.5);
    expect(auroc([0, 0, 1, 1], [0.1, 0.2, 0.8, 0.9])).toBe(1);
  });

  test("fits refuse to run without both classes", () => {
    expect(calibrationIntercept([0, 0, 0], [0.1, 0.2, 0.3])).toBeNull();
    expect(calibrationLine([1, 1], [0.1, 0.2])).toBeNull();
  });

  test("a perfectly separated sample cannot be fitted and returns null rather than a huge number", () => {
    const y = [0, 0, 0, 0, 1, 1, 1, 1];
    const p = [0.1, 0.2, 0.3, 0.4, 0.6, 0.7, 0.8, 0.9];
    expect(calibrationLine(y, p)).toBeNull();
  });
});

describe("adjustments", () => {
  test("intercept-only fit makes the mean adjusted prediction equal the event rate", () => {
    const fit = fitAdjustment(ref.y, ref.p, "intercept");
    expect(fit.slope).toBe(1);
    const adjusted = ref.p.map((v) => applyAdjustment(v, fit));
    const meanAdjusted = adjusted.reduce((a, b) => a + b, 0) / adjusted.length;
    const rate = ref.y.reduce((a, b) => a + b, 0) / ref.y.length;
    expect(meanAdjusted).toBeCloseTo(rate, 6);
  });

  test("applyAdjustment is monotone and keeps probabilities strictly inside 0 and 1", () => {
    const fit = { intercept: -1, slope: 0.6 };
    const out = [0, 0.01, 0.3, 0.9, 1].map((v) => applyAdjustment(v, fit));
    out.forEach((v, i) => {
      expect(v).toBeGreaterThan(0);
      expect(v).toBeLessThan(1);
      if (i > 0) expect(v).toBeGreaterThanOrEqual(out[i - 1]);
    });
  });

  test("logit and sigmoid are inverse", () => {
    expect(sigmoid(logit(0.37))).toBeCloseTo(0.37, 10);
    expect(sigmoid(-800)).toBe(0);
    expect(sigmoid(800)).toBe(1);
  });
});

describe("resampling and bins", () => {
  test("the seeded generator repeats and differs by seed", () => {
    const a = makeRng(3);
    const b = makeRng(3);
    expect([a(), a()]).toEqual([b(), b()]);
    expect(makeRng(4)()).not.toBe(makeRng(3)());
  });

  test("bootstrap interval is deterministic, contains the estimate here, and is ordered", () => {
    const first = bootstrapInterval(ref.y, ref.p, auroc, { repeats: 200 });
    const second = bootstrapInterval(ref.y, ref.p, auroc, { repeats: 200 });
    expect(first).toEqual(second);
    expect(first.low).toBeLessThan(first.high);
    expect(first.low).toBeLessThan(ref.auroc);
    expect(first.high).toBeGreaterThan(ref.auroc);
  });

  test("bootstrap gives null when every resample has one class", () => {
    expect(bootstrapInterval(Array(10).fill(0), Array(10).fill(0.5), auroc, { repeats: 20 })).toBeNull();
  });

  test("reliability bins have equal-ish sizes and sum to n", () => {
    const rows = reliabilityBins(ref.y, ref.p, 4);
    expect(rows).toHaveLength(4);
    expect(rows.reduce((s, r) => s + r.n, 0)).toBe(80);
    expect(rows.map((r) => r.meanPredicted)).toEqual([...rows.map((r) => r.meanPredicted)].sort((a, b) => a - b));
  });

  test("reportable needs at least 50 events and 50 non-events", () => {
    const make = (events, nonEvents) => [...Array(events).fill(1), ...Array(nonEvents).fill(0)];
    expect(reportable(make(50, 50))).toBe(true);
    expect(reportable(make(49, 500))).toBe(false);
    expect(reportable(make(500, 49))).toBe(false);
  });
});

describe("cross-validated recalibration", () => {
  // predictions that are systematically too high by about -1 on the logit scale
  const rng = makeRng(21);
  const n = 400;
  const p = Array.from({ length: n }, () => 0.15 + rng() * 0.7);
  const y = p.map((v) => (rng() < sigmoid(logit(v) - 1) ? 1 : 0));

  test("held-out calibration-in-the-large moves towards zero and Brier does not get worse", () => {
    const cv = crossValidateAdjustment(y, p, "intercept");
    expect(Math.abs(cv.interceptBefore)).toBeGreaterThan(0.6);
    expect(Math.abs(cv.interceptAfter)).toBeLessThan(0.2);
    expect(cv.brierAfter).toBeLessThan(cv.brierBefore);
    expect(cv.folds).toBe(5);
  });

  test("is deterministic", () => {
    expect(crossValidateAdjustment(y, p, "intercept_slope")).toEqual(crossValidateAdjustment(y, p, "intercept_slope"));
  });
});
