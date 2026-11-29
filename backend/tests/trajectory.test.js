const { fitTrajectory, timeToThreshold, theilSen, toPoints, MIN_SPAN_DAYS } = require("../utils/trajectory");

// Expected slopes, intervals and fitted values were computed independently with
// scipy.stats.theilslopes(y, x, 0.95), x in years since the first date (days / 365.25).
const DAY_MS = 24 * 60 * 60 * 1000;
const YEAR_DAYS = 365.25;

const QUARTERLY = ["2023-01-01", "2023-04-01", "2023-07-01", "2023-10-01", "2024-01-01", "2024-04-01", "2024-07-01", "2024-10-01", "2025-01-01"];
const series = (dates, values) => dates.map((date, i) => ({ date, value: values[i] }));
const linearValues = QUARTERLY.map((d) => Math.round((90 - (5 * (new Date(d) - new Date(QUARTERLY[0]))) / DAY_MS / YEAR_DAYS) * 1e6) / 1e6);

const NOISY = series(QUARTERLY, [88, 84.5, 86, 80, 79, 76.5, 77, 71, 70]);
const FLAT = series(QUARTERLY, [62, 64, 61, 63, 62, 64, 61, 63, 62]);
const LINEAR = series(QUARTERLY, linearValues);
const OUTLIER = LINEAR.map((p, i) => (i === 4 ? { ...p, value: 20 } : p));
const HBA1C = series(["2023-01-15", "2023-07-15", "2024-01-15", "2024-07-15", "2025-01-15"], [6.6, 6.9, 7.0, 7.4, 7.5]);

describe("fitTrajectory", () => {
  test("recovers a perfectly linear decline", () => {
    const fit = fitTrajectory(LINEAR);
    expect(fit.status).toBe("ok");
    expect(fit.trend).toBe("falling");
    expect(fit.slopePerYear).toBeCloseTo(-5, 4);
    expect(fit.intervalPerYear[0]).toBeCloseTo(-5, 4);
    expect(fit.intervalPerYear[1]).toBeCloseTo(-5, 4);
    expect(fit.fittedAtLast).toBeCloseTo(79.993155, 4);
    expect(fit.nPoints).toBe(9);
    expect(fit.spanDays).toBe(731);
  });

  test("matches scipy on a noisy decline", () => {
    const fit = fitTrajectory(NOISY);
    expect(fit.slopePerYear).toBeCloseTo(-8.981557377, 6);
    expect(fit.intervalPerYear[0]).toBeCloseTo(-10.703296703, 6);
    expect(fit.intervalPerYear[1]).toBeCloseTo(-6.985655738, 6);
    expect(fit.fittedAtLast).toBeCloseTo(70, 6);
    expect(fit.trend).toBe("falling");
  });

  test("a flat series has a zero slope and no clear trend", () => {
    const fit = fitTrajectory(FLAT);
    expect(fit.slopePerYear).toBeCloseTo(0, 9);
    expect(fit.intervalPerYear[0]).toBeCloseTo(-2.017955801, 6);
    expect(fit.intervalPerYear[1]).toBeCloseTo(1.601973684, 6);
    expect(fit.trend).toBe("no_clear_trend");
  });

  test("one wild result does not move the slope", () => {
    const fit = fitTrajectory(OUTLIER);
    expect(fit.slopePerYear).toBeCloseTo(-5, 4);
    expect(fit.fittedAtLast).toBeCloseTo(78.747433, 3);
    expect(fit.lastValue).toBe(OUTLIER[8].value);
  });

  test("matches scipy on a rising HbA1c", () => {
    const fit = fitTrajectory(HBA1C);
    expect(fit.slopePerYear).toBeCloseTo(0.474333806, 6);
    expect(fit.intervalPerYear[0]).toBeCloseTo(0.198505435, 6);
    expect(fit.intervalPerYear[1]).toBeCloseTo(0.802747253, 6);
    expect(fit.fittedAtLast).toBeCloseTo(7.475307798, 6);
    expect(fit.trend).toBe("rising");
  });

  test("three points exactly 180 days apart are enough, and the interval then spans the pairwise slopes", () => {
    const fit = fitTrajectory(series(["2024-01-01", "2024-03-15", "2024-06-29"], [70, 66, 62]));
    expect(fit.status).toBe("ok");
    expect(fit.spanDays).toBe(MIN_SPAN_DAYS);
    expect(fit.slopePerYear).toBeCloseTo(-16.233333333, 6);
    expect(fit.intervalPerYear[0]).toBeCloseTo(-19.743243243, 6);
    expect(fit.intervalPerYear[1]).toBeCloseTo(-13.783018868, 6);
  });

  test("handles two readings on the same day like scipy (tie correction)", () => {
    const fit = fitTrajectory(series(["2023-01-01", "2023-01-01", "2023-07-01", "2024-01-01", "2024-07-01"], [80, 82, 76, 72, 69]));
    expect(fit.slopePerYear).toBeCloseTo(-8.005479452, 6);
    expect(fit.intervalPerYear[0]).toBeCloseTo(-12.107734807, 6);
    expect(fit.intervalPerYear[1]).toBeCloseTo(-6.020604396, 6);
  });

  test("two points are insufficient, with the reason and no number", () => {
    const fit = fitTrajectory(series(["2023-01-01", "2024-01-01"], [80, 70]));
    expect(fit).toMatchObject({ status: "insufficient_data", slopePerYear: null, intervalPerYear: null, projection: null, nPoints: 2 });
    expect(fit.reason).toMatch(/at least 3 results/);
  });

  test("a short span is insufficient even with many points", () => {
    const fit = fitTrajectory(series(["2024-01-01", "2024-02-01", "2024-03-01", "2024-04-01", "2024-05-01"], [80, 78, 76, 74, 72]));
    expect(fit.status).toBe("insufficient_data");
    expect(fit.reason).toMatch(/at least 180 days; these span 121/);
  });

  test("one day short of the minimum span is insufficient", () => {
    const fit = fitTrajectory(series(["2024-01-01", "2024-03-15", "2024-06-28"], [70, 66, 62]));
    expect(fit.status).toBe("insufficient_data");
    expect(fit.spanDays).toBe(MIN_SPAN_DAYS - 1);
  });

  test("results from fewer than three different days are insufficient", () => {
    const fit = fitTrajectory(series(["2024-01-01", "2024-01-01", "2024-12-01"], [70, 71, 62]));
    expect(fit.status).toBe("insufficient_data");
    expect(fit.reason).toMatch(/different days/);
  });

  test("empty and invalid input is insufficient, never an error", () => {
    expect(fitTrajectory([]).status).toBe("insufficient_data");
    expect(fitTrajectory(null).status).toBe("insufficient_data");
    expect(fitTrajectory([{ date: "nope", value: 3 }, { date: "2024-01-01", value: NaN }, null]).nPoints).toBe(0);
  });

  test("input order does not matter and the input is not modified", () => {
    const shuffled = [...NOISY].reverse();
    const copy = JSON.parse(JSON.stringify(shuffled));
    expect(fitTrajectory(shuffled).slopePerYear).toBeCloseTo(-8.981557377, 6);
    expect(shuffled).toEqual(copy);
  });

  test("projects twelve months ahead from the fitted line with a range from the slope interval", () => {
    const fit = fitTrajectory(NOISY);
    expect(fit.projection.months).toBe(12);
    expect(fit.projection.value).toBeCloseTo(70 - 8.981557, 1);
    expect(fit.projection.valueRange[0]).toBeCloseTo(70 - 10.703297, 1);
    expect(fit.projection.valueRange[1]).toBeCloseTo(70 - 6.985656, 1);
    expect(fit.projection.date.slice(0, 10)).toBe("2026-01-01");
  });
});

describe("timeToThreshold", () => {
  test("a perfectly linear decline gives a tight range", () => {
    const result = timeToThreshold(LINEAR, 60, "below");
    expect(result.status).toBe("reaches");
    expect(result.months).toBe(48);
    expect(result.monthsRange).toEqual([48, 48]);
    expect(result.date.slice(0, 4)).toBe("2028");
  });

  test("a noisy decline gives the central and the slope-interval months (checked against scipy)", () => {
    const result = timeToThreshold(NOISY, 30, "below");
    expect(result.status).toBe("reaches");
    expect(result.months).toBe(53);
    expect(result.monthsRange).toEqual([45, 69]);
  });

  test("a rising measure towards a higher threshold", () => {
    const result = timeToThreshold(HBA1C, 8, "above");
    expect(result.status).toBe("reaches");
    expect(result.months).toBe(13);
    expect(result.monthsRange).toEqual([8, 32]);
  });

  test("an outlier does not change the estimate", () => {
    expect(timeToThreshold(OUTLIER, 60, "below").months).toBe(45);
  });

  test("a rising series is not trending towards a threshold below it", () => {
    const rising = series(QUARTERLY, [50, 52, 53, 55, 57, 58, 60, 62, 63]);
    const result = timeToThreshold(rising, 30, "below");
    expect(result).toMatchObject({ status: "not_trending_towards", months: null, monthsRange: null, date: null });
    expect(result.reason).toMatch(/moving away/);
  });

  test("a flat series is not trending towards anything, because its interval includes zero", () => {
    const result = timeToThreshold(FLAT, 30, "below");
    expect(result.status).toBe("not_trending_towards");
    expect(result.reason).toMatch(/no clear trend/);
  });

  test("a falling series whose slope interval includes zero is not reported as heading for the threshold", () => {
    const wobbly = series(QUARTERLY, [70, 72, 68, 71, 66, 70, 65, 69, 64]);
    const fit = fitTrajectory(wobbly);
    expect(fit.slopePerYear).toBeLessThan(0);
    expect(fit.trend).toBe("no_clear_trend");
    expect(timeToThreshold(wobbly, 30, "below").status).toBe("not_trending_towards");
  });

  test("reports a value that is already past the threshold", () => {
    expect(timeToThreshold(NOISY, 75, "below")).toMatchObject({ status: "already_beyond", months: 0 });
    expect(timeToThreshold(HBA1C, 7, "above").status).toBe("already_beyond");
  });

  test("a trend too slow to matter is beyond the horizon, not a number of decades", () => {
    const slow = series(["2023-01-01", "2023-07-01", "2024-01-01", "2024-07-01", "2025-01-01"], [90, 89.5, 89, 88.5, 88]);
    const result = timeToThreshold(slow, 30, "below");
    expect(result.status).toBe("beyond_horizon");
    expect(result.months).toBeNull();
  });

  test("insufficient data is passed on with its reason", () => {
    const result = timeToThreshold(series(["2024-01-01", "2024-02-01"], [70, 69]), 60, "below");
    expect(result).toMatchObject({ status: "insufficient_data", months: null });
    expect(result.reason).toBeTruthy();
  });

  test("the earliest end of the range is never later than the central estimate", () => {
    const series1 = series(["2023-01-01", "2023-07-01", "2024-01-01", "2024-07-01", "2025-01-01"], [100, 92, 90, 80, 76]);
    const fit = fitTrajectory(series1);
    expect(fit.trend).toBe("falling");
    const result = timeToThreshold(series1, 60, "below");
    expect(result.status).toBe("reaches");
    expect(result.monthsRange[0]).toBeLessThanOrEqual(result.months);
    expect(result.monthsRange[1]).toBeGreaterThanOrEqual(result.months);
  });
});

describe("helpers", () => {
  test("toPoints drops invalid entries and sorts", () => {
    const points = toPoints([{ date: "2024-02-01", value: 2 }, { date: "bad", value: 1 }, { date: "2024-01-01", value: 1 }, { date: "2024-03-01", value: "x" }]);
    expect(points.map((p) => p.value)).toEqual([1, 2]);
  });

  test("theilSen is exact on a line", () => {
    const { slope, intercept } = theilSen([0, 1, 2, 3], [1, 3, 5, 7]);
    expect(slope).toBe(2);
    expect(intercept).toBe(1);
  });
});
