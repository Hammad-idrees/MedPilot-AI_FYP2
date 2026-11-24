const { assignOutcome, collectSamples, STATUS } = require("../utils/riskOutcomes");

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2027-01-01T12:00:00Z");
const daysBeforeNow = (n) => new Date(NOW.getTime() - n * DAY);
const patient = { dateOfBirth: new Date("1970-06-15"), gender: "MALE" };
const lab = (code, value, days) => ({ code, value, date: daysBeforeNow(days) });
const assessment = (extra = {}) => ({ id: 1, patientId: 1, createdAt: daysBeforeNow(200), probability: 0.5, rawProbability: 0.5, ...extra });
const run = (condition, labs, extra = {}, windowDays = 90) => assignOutcome({ condition, assessment: assessment(extra), labs, patient, now: NOW, windowDays });

// The status keys "confirmed" / "not_confirmed" are kept for API compatibility: they mean "later abnormal result" and
// "no later abnormal result", a screening-positive and not a diagnosis.
describe("diabetes outcome", () => {
  test("a later HbA1c of 6.5 or more counts as a later abnormal result", () => {
    expect(run("diabetes", [lab("HBA1C", 6.5, 100)])).toEqual({ status: STATUS.CONFIRMED, observed: 1, repeatAbnormal: 0 });
  });

  test("a later fasting glucose of 126 or more is a later abnormal result", () => {
    expect(run("diabetes", [lab("GLU_F", 126, 100)]).status).toBe(STATUS.CONFIRMED);
  });

  test("later results below both cut-offs are no later abnormal result", () => {
    expect(run("diabetes", [lab("HBA1C", 6.4, 100), lab("GLU_F", 125, 90)])).toEqual({ status: STATUS.NOT_CONFIRMED, observed: 0, repeatAbnormal: 0 });
  });

  test("a positive wins when later tests disagree", () => {
    expect(run("diabetes", [lab("HBA1C", 5.8, 100), lab("GLU_F", 131, 90)]).status).toBe(STATUS.CONFIRMED);
  });

  test("random glucose and other tests do not count, so no later test means no follow-up data", () => {
    const outcome = run("diabetes", [lab("GLU_R", 300, 100), lab("CHOL", 250, 100)]);
    expect(outcome).toEqual({ status: STATUS.NO_FOLLOW_UP, observed: null });
  });

  test("no labs at all is no follow-up data, never a negative", () => {
    expect(run("diabetes", [])).toEqual({ status: STATUS.NO_FOLLOW_UP, observed: null });
  });

  test("a positive result on or before the assessment excludes the patient as already diagnosed", () => {
    expect(run("diabetes", [lab("HBA1C", 7.1, 300), lab("HBA1C", 7.4, 100)]).status).toBe(STATUS.ALREADY_DIAGNOSED);
    expect(run("diabetes", [{ code: "GLU_F", value: 140, date: assessment().createdAt }, lab("GLU_F", 150, 100)]).status).toBe(STATUS.ALREADY_DIAGNOSED);
  });

  test("known diabetes recorded in the profile at assessment time excludes the patient even with no earlier lab", () => {
    expect(run("diabetes", [lab("HBA1C", 8, 100)], { knownDiabetes: true }).status).toBe(STATUS.ALREADY_DIAGNOSED);
    expect(run("diabetes", [lab("HBA1C", 8, 100)], { knownDiabetes: false }).status).toBe(STATUS.CONFIRMED);
    expect(run("diabetes", [lab("HBA1C", 8, 100)], { knownDiabetes: null }).status).toBe(STATUS.CONFIRMED);
  });

  test("a prior normal result does not exclude and is not itself a follow-up result", () => {
    expect(run("diabetes", [lab("HBA1C", 5.5, 300)]).status).toBe(STATUS.NO_FOLLOW_UP);
    expect(run("diabetes", [lab("HBA1C", 5.5, 300), lab("HBA1C", 6.8, 50)]).status).toBe(STATUS.CONFIRMED);
  });

  test("results dated after the injected now are ignored", () => {
    expect(run("diabetes", [{ code: "HBA1C", value: 9, date: new Date(NOW.getTime() + DAY) }]).status).toBe(STATUS.NO_FOLLOW_UP);
  });
});

describe("kidney outcome", () => {
  test("a later creatinine giving eGFR under 60 is a later abnormal result", () => {
    expect(run("kidney", [lab("CREAT", 2.0, 100)]).status).toBe(STATUS.CONFIRMED);
  });

  test("a later creatinine giving eGFR of 60 or more is no later abnormal result", () => {
    expect(run("kidney", [lab("CREAT", 1.0, 100)])).toEqual({ status: STATUS.NOT_CONFIRMED, observed: 0, repeatAbnormal: 0 });
  });

  test("a later UACR of 30 or more is abnormal even when eGFR is normal", () => {
    expect(run("kidney", [lab("CREAT", 1.0, 100), lab("UACR", 30, 90)]).status).toBe(STATUS.CONFIRMED);
    expect(run("kidney", [lab("UACR", 29, 90)]).status).toBe(STATUS.NOT_CONFIRMED);
  });

  test("an earlier eGFR under 60 or UACR of 30 or more is a prevalent case and excluded", () => {
    expect(run("kidney", [lab("CREAT", 2.1, 300), lab("CREAT", 2.2, 100)]).status).toBe(STATUS.ALREADY_DIAGNOSED);
    expect(run("kidney", [lab("UACR", 80, 300)]).status).toBe(STATUS.ALREADY_DIAGNOSED);
  });

  test("known diabetes in the profile is not a kidney exclusion", () => {
    expect(run("kidney", [lab("CREAT", 1.0, 100)], { knownDiabetes: true }).status).toBe(STATUS.NOT_CONFIRMED);
  });

  test("with no recorded sex eGFR cannot be calculated, so creatinine gives no follow-up data", () => {
    const outcome = assignOutcome({ condition: "kidney", assessment: assessment(), labs: [lab("CREAT", 2.5, 100)], patient: { ...patient, gender: "OTHER" }, now: NOW, windowDays: 90 });
    expect(outcome.status).toBe(STATUS.NO_FOLLOW_UP);
  });
});

describe("repeat-abnormal second tier (counted beside the primary outcome, never replaces it)", () => {
  test("diabetes: one abnormal later result is not a repeat, two are", () => {
    expect(run("diabetes", [lab("HBA1C", 7, 100)]).repeatAbnormal).toBe(0);
    expect(run("diabetes", [lab("HBA1C", 7, 100), lab("HBA1C", 5.5, 60)]).repeatAbnormal).toBe(0);
    expect(run("diabetes", [lab("HBA1C", 7, 100), lab("HBA1C", 6.5, 60)]).repeatAbnormal).toBe(1);
    expect(run("diabetes", [lab("HBA1C", 7, 100), lab("GLU_F", 130, 60)]).repeatAbnormal).toBe(1);
  });

  test("diabetes: results on or before the assessment are not later results", () => {
    // the earlier abnormal one excludes the patient as already diagnosed, so no outcome and no repeat flag
    const outcome = run("diabetes", [lab("HBA1C", 7, 300), lab("HBA1C", 7.2, 100)]);
    expect(outcome.status).toBe(STATUS.ALREADY_DIAGNOSED);
    expect(outcome).not.toHaveProperty("repeatAbnormal");
  });

  test("kidney: two abnormal results need to be at least 90 days apart", () => {
    expect(run("kidney", [lab("CREAT", 2.0, 100)]).repeatAbnormal).toBe(0);
    expect(run("kidney", [lab("CREAT", 2.0, 140), lab("CREAT", 2.0, 50)]).repeatAbnormal).toBe(1); // exactly 90 days
    expect(run("kidney", [lab("CREAT", 2.0, 139), lab("CREAT", 2.0, 50)]).repeatAbnormal).toBe(0); // 89 days
    expect(run("kidney", [lab("CREAT", 2.0, 150), lab("UACR", 45, 50)]).repeatAbnormal).toBe(1);
  });

  test("kidney: a normal result between two abnormal ones does not break the pair, and a lone abnormal one stays a single result", () => {
    expect(run("kidney", [lab("CREAT", 2.0, 150), lab("CREAT", 1.0, 100), lab("UACR", 80, 50)]).repeatAbnormal).toBe(1);
    expect(run("kidney", [lab("CREAT", 1.0, 150), lab("CREAT", 1.0, 100), lab("UACR", 80, 50)]).repeatAbnormal).toBe(0);
  });

  test("collectSamples carries the flag and the primary outcome is unchanged by it", () => {
    const patients = new Map([[1, patient], [2, patient]]);
    const labsByPatient = new Map([[1, [lab("HBA1C", 7, 100), lab("HBA1C", 7.5, 50)]], [2, [lab("HBA1C", 7, 100)]]]);
    const rows = [assessment({ id: 1, patientId: 1 }), assessment({ id: 2, patientId: 2 })];
    const { samples } = collectSamples("diabetes", rows, { labsByPatient, patients, now: NOW, windowDays: 90 });
    expect(samples.map((s) => [s.y, s.repeat])).toEqual([[1, 1], [1, 0]]);
  });
});

describe("heart, probability and window", () => {
  test("heart has no structured outcome and none is invented", () => {
    const outcome = run("heart", [lab("HBA1C", 9, 100), lab("CREAT", 3, 100)]);
    expect(outcome.status).toBe(STATUS.UNSUPPORTED);
    expect(outcome.observed).toBeNull();
    expect(outcome.reason).toMatch(/No structured outcome/);
  });

  test("a null probability is excluded", () => {
    expect(run("diabetes", [lab("HBA1C", 8, 100)], { probability: null }).status).toBe(STATUS.NO_PROBABILITY);
  });

  test("an assessment younger than the window is not assessed, and exactly the window old is", () => {
    expect(run("diabetes", [lab("HBA1C", 8, 5)], { createdAt: daysBeforeNow(89) }).status).toBe(STATUS.WINDOW_NOT_ELAPSED);
    expect(run("diabetes", [lab("HBA1C", 8, 5)], { createdAt: daysBeforeNow(90) }).status).toBe(STATUS.CONFIRMED);
  });

  test("the window comes from the setting", () => {
    const labs = [lab("HBA1C", 8, 5)];
    expect(run("diabetes", labs, { createdAt: daysBeforeNow(100) }, 180).status).toBe(STATUS.WINDOW_NOT_ELAPSED);
    expect(run("diabetes", labs, { createdAt: daysBeforeNow(100) }, 30).status).toBe(STATUS.CONFIRMED);
  });

  test("an unknown condition is unsupported", () => {
    expect(run("hypertension", []).status).toBe(STATUS.UNSUPPORTED);
  });
});

describe("collectSamples", () => {
  const patients = new Map([[1, patient], [2, patient], [3, patient]]);
  const labsByPatient = new Map([
    [1, [lab("HBA1C", 7, 100)]],
    [2, [lab("HBA1C", 5.4, 100)]],
    [3, [lab("HBA1C", 7, 300)]],
  ]);
  const context = { labsByPatient, patients, now: NOW, windowDays: 90 };
  const rows = [
    assessment({ id: 1, patientId: 1, probability: 0.7, rawProbability: 0.8 }),
    assessment({ id: 2, patientId: 2, probability: 0.2, rawProbability: 0.2 }),
    assessment({ id: 3, patientId: 3 }),
    assessment({ id: 4, patientId: 1, createdAt: daysBeforeNow(250) }),
    assessment({ id: 5, patientId: 2, probability: null }),
  ];

  test("keeps one usable assessment per patient (the earliest), with raw and shown probabilities", () => {
    const { samples, counts } = collectSamples("diabetes", rows, context);
    expect(samples).toEqual([
      { patientId: 1, y: 1, repeat: 0, raw: 0.5, shown: 0.5 }, // assessment 4 is earlier than 1
      { patientId: 2, y: 0, repeat: 0, raw: 0.2, shown: 0.2 },
    ]);
    expect(counts[STATUS.ALREADY_DIAGNOSED]).toBe(1);
    expect(counts[STATUS.NO_PROBABILITY]).toBe(1);
    expect(counts.duplicate_of_patient).toBe(1);
  });

  test("uses the raw probability for samples when an adjustment changed the shown one", () => {
    const { samples } = collectSamples("diabetes", [rows[0]], context);
    expect(samples[0]).toMatchObject({ raw: 0.8, shown: 0.7 });
  });

  test("heart returns unsupported with no samples", () => {
    expect(collectSamples("heart", rows, context)).toMatchObject({ supported: false, samples: [] });
  });

  test("assessments of unknown patients are skipped, and inputs are not mutated", () => {
    const copy = JSON.parse(JSON.stringify(rows));
    const out = collectSamples("diabetes", [assessment({ id: 9, patientId: 99 })], context);
    expect(out.samples).toEqual([]);
    collectSamples("diabetes", rows, context);
    expect(JSON.parse(JSON.stringify(rows))).toEqual(copy);
  });
});
