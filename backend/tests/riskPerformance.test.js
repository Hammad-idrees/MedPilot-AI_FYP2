const { summarisePerformance, wilson } = require("../utils/riskPerformance");
const { proposeRecalibration, eligibility } = require("../utils/riskRecalibration");
const m = require("../utils/riskMetrics");

// Synthetic cohorts: the model scores are too high by one logit unit and a little too spread out.
function cohort(n, { seed = 3, shift = -1, slope = 0.8 } = {}) {
  const rng = m.makeRng(seed);
  return Array.from({ length: n }, () => {
    const raw = 0.05 + rng() * 0.9;
    const y = rng() < m.sigmoid(shift + slope * m.logit(raw)) ? 1 : 0;
    return { y, raw, shown: raw };
  });
}
const counts = (samples) => ({ events: samples.filter((s) => s.y === 1).length, nonEvents: samples.filter((s) => s.y === 0).length });

describe("summarisePerformance refusal rule", () => {
  test("under 30 patients gives counts and bands with no rates and no metrics", () => {
    const out = summarisePerformance(cohort(20));
    expect(out.n).toBe(20);
    expect(out.descriptive.message).toMatch(/Not enough data yet/);
    expect(out.metrics).toEqual({ status: "not_enough_data", message: expect.stringMatching(/Not enough data yet.*50 patients with a later abnormal result and 50 with no later abnormal result/) });
    out.byBand.forEach((row) => expect(row).not.toHaveProperty("observedRate"));
    expect(out.metrics).not.toHaveProperty("auroc");
    expect(out.metrics).not.toHaveProperty("calibrationSlope");
  });

  test("49 events with many non-events still refuses; 50 and 50 reports with intervals", () => {
    const make = (events, nonEvents) => [...Array(events).fill(0).map((_, i) => ({ y: 1, raw: 0.4 + (i % 50) / 100, shown: 0 })), ...Array(nonEvents).fill(0).map((_, i) => ({ y: 0, raw: 0.1 + (i % 60) / 100, shown: 0 }))];
    expect(summarisePerformance(make(49, 400)).metrics.status).toBe("not_enough_data");
    expect(summarisePerformance(make(400, 49)).metrics.status).toBe("not_enough_data");
    const ok = summarisePerformance(make(50, 50));
    expect(ok.metrics.status).toBe("ok");
    expect(ok.metrics.auroc.value).toBeGreaterThan(0.5);
    expect(ok.metrics.auroc.interval.low).toBeLessThan(ok.metrics.auroc.interval.high);
  });

  test("with enough data AUROC matches the direct computation and calibration shows the over-prediction", () => {
    const samples = cohort(300);
    const out = summarisePerformance(samples);
    const { events, nonEvents } = counts(samples);
    expect(events).toBeGreaterThanOrEqual(50);
    expect(nonEvents).toBeGreaterThanOrEqual(50);
    expect(out.metrics.auroc.value).toBeCloseTo(m.auroc(samples.map((s) => s.y), samples.map((s) => s.raw)), 3);
    expect(out.metrics.calibrationIntercept.value).toBeLessThan(-0.5);
    expect(out.descriptive.meanPredicted).toBeGreaterThan(out.descriptive.observedRate);
    expect(out.descriptive.difference).toBeGreaterThan(0.05);
    expect(out.descriptive.bins.length).toBeGreaterThanOrEqual(3);
  });

  test("bands use the thresholds given and report each band's count", () => {
    const samples = cohort(120);
    const out = summarisePerformance(samples, { band: { mediumFrom: 0.2, highFrom: 0.8 } });
    expect(out.bandsUsed).toEqual({ mediumFrom: 0.2, highFrom: 0.8 });
    expect(out.byBand.map((b) => b.band)).toEqual(["low", "medium", "high"]);
    expect(out.byBand.reduce((s, b) => s + b.n, 0)).toBe(120);
    expect(out.byBand[0].n).toBe(samples.filter((s) => s.raw < 0.2).length);
  });

  test("a shown block appears only when some shown probability differs from the raw one", () => {
    const samples = cohort(100);
    expect(summarisePerformance(samples).shown).toBeNull();
    const adjusted = samples.map((s) => ({ ...s, shown: m.applyAdjustment(s.raw, { intercept: -1, slope: 1 }) }));
    expect(summarisePerformance(adjusted).shown.meanPredicted).toBeLessThan(summarisePerformance(adjusted).descriptive.meanPredicted);
  });

  test("states the data caveats", () => {
    const caveats = require("../utils/riskPerformance").CAVEATS.join(" ");
    expect(caveats).toMatch(/Verification bias.*Samples are small/s);
    expect(caveats).toMatch(/A single later abnormal test is not a diagnosis: ADA requires confirmation and KDIGO requires abnormality for at least 3 months, so these rates overstate true disease\./);
  });

  test("counts the stricter repeat-abnormal tier beside the primary count, without changing the metrics", () => {
    const samples = cohort(120).map((s, i) => ({ ...s, repeat: s.y === 1 && i % 2 === 0 ? 1 : 0 }));
    const out = summarisePerformance(samples);
    expect(out.repeatAbnormal).toBe(samples.filter((s) => s.repeat === 1).length);
    expect(out.repeatAbnormal).toBeLessThan(out.confirmed);
    const without = summarisePerformance(samples.map(({ repeat, ...rest }) => rest));
    expect(without.repeatAbnormal).toBe(0);
    expect(without.metrics).toEqual(out.metrics);
  });

  test("Wilson interval matches the standard formula", () => {
    // 8 of 20: well-known value (0.2188, 0.6134)
    const ci = wilson(8, 20);
    expect(ci.low).toBeCloseTo(0.219, 2);
    expect(ci.high).toBeCloseTo(0.613, 2);
    expect(wilson(0, 0)).toBeNull();
  });
});

describe("recalibration eligibility", () => {
  test.each([
    [30, 30, [], /needs at least 100 patients with a later abnormal result and 100 with none/],
    [99, 99, [], /needs at least 100 patients with a later abnormal result and 100 with none/],
    [99, 500, [], /needs at least 100/],
    [500, 99, [], /needs at least 100/],
    [100, 99, [], /needs at least 100/],
    [100, 100, ["intercept"], /slope adjustment needs at least 200/],
    [199, 400, ["intercept"], /slope adjustment needs at least 200/],
    [200, 200, ["intercept", "intercept_slope"], null],
  ])("%p with a later abnormal result and %p without", (confirmed, notConfirmed, kinds, reason) => {
    const e = eligibility(confirmed, notConfirmed);
    expect(e.kinds).toEqual(kinds);
    if (reason) expect(e.reason).toMatch(reason);
    else expect(e.reason).toBeNull();
  });
});

describe("proposeRecalibration", () => {
  test("refuses at 99 + 99, accepts at 100 + 100, and an intercept-only proposal never offers the slope", () => {
    const make = (events, nonEvents) => [
      ...Array.from({ length: events }, (_, i) => ({ y: 1, raw: 0.3 + (i % 10) * 0.05 })),
      ...Array.from({ length: nonEvents }, (_, i) => ({ y: 0, raw: 0.2 + (i % 10) * 0.05 })),
    ];
    const refused = proposeRecalibration(make(99, 99));
    expect(refused.ok).toBe(false);
    expect(refused.eligibility.kinds).toEqual([]);
    expect(proposeRecalibration(make(100, 99)).ok).toBe(false);
    const accepted = proposeRecalibration(make(100, 100));
    expect(accepted.ok).toBe(true);
    expect(accepted.kind).toBe("intercept");
    expect(accepted.counts).toMatchObject({ confirmed: 100, notConfirmed: 100 });
    expect(proposeRecalibration(make(100, 100), { kind: "intercept_slope" }).ok).toBe(false);
  });

  test("refuses below the minimum and says why, with no fitted numbers", () => {
    const out = proposeRecalibration(cohort(40));
    expect(out.ok).toBe(false);
    expect(out.reason).toMatch(/needs at least 100 patients with a later abnormal result and 100 with none/);
    expect(out).not.toHaveProperty("intercept");
  });

  test("intercept-only fit agrees with an independent calculation and equalises the mean", () => {
    const samples = cohort(400, { slope: 1, shift: -0.9, seed: 8 });
    const out = proposeRecalibration(samples);
    expect(out.ok).toBe(true);
    expect(out.kind).toBe("intercept");
    expect(out.slope).toBe(1);

    // reference: bisection on sum(y - sigmoid(logit(p) + a)) = 0, written independently of the Newton fit
    const y = samples.map((s) => s.y);
    const lp = samples.map((s) => m.logit(s.raw));
    const gap = (a) => y.reduce((t, v, i) => t + v - 1 / (1 + Math.exp(-(lp[i] + a))), 0);
    let low = -20;
    let high = 20;
    for (let i = 0; i < 100; i += 1) {
      const mid = (low + high) / 2;
      if (gap(mid) > 0) low = mid;
      else high = mid;
    }
    expect(out.intercept).toBeCloseTo((low + high) / 2, 6);
    expect(out.intercept).toBeLessThan(-0.5);
    expect(out.interval.intercept.low).toBeLessThan(out.intercept);
    expect(out.interval.intercept.high).toBeGreaterThan(out.intercept);
    expect(out.apparent.after.meanPredicted).toBeCloseTo(out.apparent.after.observedRate, 2);
    expect(Math.abs(out.apparent.after.calibrationIntercept)).toBeLessThan(0.01);
    expect(Math.abs(out.crossValidated.interceptAfter)).toBeLessThan(Math.abs(out.crossValidated.interceptBefore));
  });

  test("slope and intercept are offered only from 200 of each, and then agree with the logistic line", () => {
    const samples = cohort(560, { slope: 0.6, shift: -0.1, seed: 4 });
    const { events, nonEvents } = counts(samples);
    expect(Math.min(events, nonEvents)).toBeGreaterThanOrEqual(200);
    const out = proposeRecalibration(samples);
    expect(out.kind).toBe("intercept_slope");
    const line = m.calibrationLine(samples.map((s) => s.y), samples.map((s) => s.raw));
    expect(out.slope).toBeCloseTo(line.slope, 8);
    expect(out.slope).toBeLessThan(0.8);
    expect(out.interval.slope.low).toBeLessThan(out.slope);
    expect(out.apparent.after.calibrationSlope).toBeCloseTo(1, 2);
    expect(out.crossValidated.brierAfter).toBeLessThanOrEqual(out.crossValidated.brierBefore);
  });

  test("asking for the slope kind without the data is refused with the reason", () => {
    const samples = cohort(300, { shift: 0, slope: 1 });
    expect(Math.min(counts(samples).events, counts(samples).nonEvents)).toBeGreaterThanOrEqual(100);
    expect(Math.min(counts(samples).events, counts(samples).nonEvents)).toBeLessThan(200);
    const out = proposeRecalibration(samples, { kind: "intercept_slope" });
    expect(out.ok).toBe(false);
    expect(out.reason).toMatch(/slope adjustment needs at least 200/);
  });

  test("an unknown kind is refused", () => {
    expect(proposeRecalibration(cohort(300, { shift: 0, slope: 1 }), { kind: "magic" }).ok).toBe(false);
  });

  test("predictions that separate the outcomes perfectly cannot be fitted", () => {
    const samples = [...Array(220)].map((_, i) => ({ y: i < 110 ? 0 : 1, raw: i < 110 ? 0.1 : 0.9 }));
    const out = proposeRecalibration(samples, { kind: "intercept" });
    // an intercept shift is still estimable here; the point is that nothing unusable is returned
    if (out.ok) expect(Math.abs(out.intercept)).toBeLessThanOrEqual(10);
    else expect(out.reason).toMatch(/could not be fitted/);
  });
});
