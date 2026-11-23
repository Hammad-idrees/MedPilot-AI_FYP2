const { buildTrajectories, CAVEAT } = require("../utils/trajectoryMeasures");
const { egfrCkdEpi2021 } = require("../utils/guidelines");

const NOW = new Date("2026-06-15T12:00:00Z");
const QUARTERLY = ["2024-06-01", "2024-09-01", "2024-12-01", "2025-03-01", "2025-06-01", "2025-09-01", "2025-12-01", "2026-03-01", "2026-06-01"];
const at = (dates, values) => dates.map((d, i) => ({ date: new Date(`${d}T00:00:00Z`), value: values[i] }));

const facts = (over = {}) => ({
  patient: { id: 1, dateOfBirth: new Date("1960-01-01T00:00:00Z"), gender: "MALE" },
  profile: null,
  labs: {},
  bp: [],
  weight: [],
  ...over,
});
const measure = (result, key) => result.measures.find((m) => m.key === key);

describe("eGFR from creatinine", () => {
  const creatinine = at(QUARTERLY, [1.0, 1.05, 1.1, 1.15, 1.2, 1.3, 1.35, 1.4, 1.5]);
  const result = measure(buildTrajectories(facts({ labs: { CREAT: creatinine } }), NOW), "egfr");

  test("is calculated per reading with the age at that date", () => {
    expect(result.series[0].value).toBe(egfrCkdEpi2021({ creatinine: 1.0, age: 64, gender: "MALE" }));
    expect(result.series[8].value).toBe(egfrCkdEpi2021({ creatinine: 1.5, age: 66, gender: "MALE" }));
    expect(result.series).toHaveLength(9);
  });

  test("falls, is adverse, and is told in plain language with the thresholds still ahead", () => {
    expect(result).toMatchObject({ status: "ok", trend: "falling", adverse: true });
    expect(result.statement).toMatch(/^eGFR is falling about \d+(\.\d)? mL\/min\/1\.73 m2 per year \(9 results over 2\.0 years; range /);
    expect(result.statement).toMatch(/At this pace it may fall below (60|30|15) in roughly \d+ months \(range \d+-\d+ months\)\./);
    expect(result.caveat).toBe(CAVEAT);
    expect(result.caveat).toMatch(/not a prediction of how treatment/);
  });

  test("lists all three thresholds, marking one already passed", () => {
    expect(result.thresholds.map((t) => [t.value, t.status])).toEqual([
      [60, "already_beyond"],
      [30, "reaches"],
      [15, expect.stringMatching(/reaches|beyond_horizon/)],
    ]);
    expect(result.thresholds[0].text).toMatch(/Already below 60/);
  });

  test("without a recorded sex eGFR is not guessed", () => {
    const patient = { id: 1, dateOfBirth: new Date("1960-01-01"), gender: "OTHER" };
    const noSex = measure(buildTrajectories(facts({ labs: { CREAT: creatinine }, patient }), NOW), "egfr");
    expect(noSex).toMatchObject({ status: "insufficient_data", statement: null });
    expect(noSex.reason).toMatch(/sex is not recorded/);
  });
});

describe("other measures", () => {
  test("HbA1c rising towards 8 says so", () => {
    const hba1c = at(["2024-06-01", "2024-12-01", "2025-06-01", "2025-12-01", "2026-06-01"], [6.6, 6.9, 7.0, 7.4, 7.5]);
    const result = measure(buildTrajectories(facts({ labs: { HBA1C: hba1c } }), NOW), "hba1c");
    expect(result).toMatchObject({ trend: "rising", adverse: true });
    expect(result.statement).toMatch(/HbA1c is rising about 0\.\d+ % per year/);
    expect(result.statement).toMatch(/may reach 8 in roughly \d+ months/);
  });

  test("a flat systolic pressure gives no clear trend and is not adverse", () => {
    const bp = at(QUARTERLY, [130, 134, 128, 132, 130, 134, 128, 132, 130]).map((r) => ({ date: r.date, systolic: r.value, diastolic: 80 }));
    const result = measure(buildTrajectories(facts({ bp }), NOW), "systolicBp");
    expect(result).toMatchObject({ status: "ok", trend: "no_clear_trend", adverse: false });
    expect(result.statement).toMatch(/shows no clear trend/);
    expect(result.thresholds[0].status).toBe("not_trending_towards");
  });

  test("a falling HbA1c is improving, not adverse", () => {
    const hba1c = at(["2024-06-01", "2024-12-01", "2025-06-01", "2025-12-01", "2026-06-01"], [9.0, 8.5, 8.0, 7.6, 7.0]);
    const result = measure(buildTrajectories(facts({ labs: { HBA1C: hba1c } }), NOW), "hba1c");
    expect(result).toMatchObject({ trend: "falling", adverse: false });
  });

  test("weight has no thresholds", () => {
    const weight = at(QUARTERLY, [90, 89, 88, 88, 87, 86, 85, 85, 84]);
    const result = measure(buildTrajectories(facts({ weight }), NOW), "weight");
    expect(result.status).toBe("ok");
    expect(result.thresholds).toEqual([]);
    expect(result.statement).toMatch(/Weight is falling about/);
  });

  test("a series whose last result is over a year old is marked stale", () => {
    const old = at(["2023-01-01", "2023-07-01", "2024-01-01", "2024-07-01"], [6.6, 6.9, 7.2, 7.4]);
    expect(measure(buildTrajectories(facts({ labs: { HBA1C: old } }), NOW), "hba1c").stale).toBe(true);
  });

  test("everything missing gives insufficient data with reasons, never numbers", () => {
    const result = buildTrajectories(facts(), NOW);
    expect(result.measures).toHaveLength(4);
    result.measures.forEach((m) => expect(m).toMatchObject({ status: "insufficient_data", statement: null, fit: null }));
    expect(measure(result, "hba1c").reason).toMatch(/at least 3 results; 0 recorded/);
  });
});
