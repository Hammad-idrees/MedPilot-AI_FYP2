const { GUIDELINES } = require("../data/treatmentGuidelines");
const { TREATMENT_EFFECTS, SOURCES } = require("../data/treatmentEffects");
const { compareRegimens, COMPARABLE_GUIDELINES, HBA1C_GOAL } = require("../utils/treatmentComparison");

// Expected values were worked out by hand from the published effect sizes in data/treatmentEffects.js, not by calling the code under test.

const guideline = (id) => GUIDELINES.find((g) => g.id === id);
const NOW = new Date("2026-11-29T00:00:00Z");
const daysAgo = (n) => new Date(NOW.getTime() - n * 86_400_000);
const item = (result, regimenId) => result.items.find((i) => i.regimenId === regimenId);

describe("data integrity", () => {
  test("every effect has a named source with a link, what was read and what it applies to", () => {
    for (const [key, effect] of Object.entries(TREATMENT_EFFECTS)) {
      if (!effect.estimate) continue;
      const source = SOURCES[effect.estimate.source];
      expect(source).toBeDefined();
      expect(source.name).toBeTruthy();
      expect(source.url).toMatch(/^https:\/\//);
      expect(source.population).toBeTruthy();
      expect(source.verification).toBeTruthy();
      expect(effect.estimate.basis).toBeTruthy();
      expect(key).toMatch(/^[a-z0-9-]+\/[a-z0-9-]+$/);
    }
  });

  test("every regimen of the three comparable guidelines either has a verified estimate or says why it has none", () => {
    for (const id of COMPARABLE_GUIDELINES) {
      for (const regimen of guideline(id).regimens) {
        const entry = TREATMENT_EFFECTS[`${id}/${regimen.id}`];
        expect(entry).toBeDefined();
        expect(Boolean(entry.estimate) !== Boolean(entry.unknownReason)).toBe(true);
      }
    }
  });

  test("the effect sizes are the ones that were read from the sources", () => {
    const e = (key) => TREATMENT_EFFECTS[key].estimate;
    expect(e("type2-diabetes/sglt2-add-on").hba1c).toEqual({ mean: -0.69, best: -0.81, worst: -0.57 });
    expect(e("type2-diabetes/sulfonylurea-alternative").hba1c).toEqual({ mean: -0.7, best: -0.85, worst: -0.56 });
    expect(e("type2-diabetes/metformin-first-line").hba1c).toEqual({ mean: -1.0, approximate: true });
    expect(e("hypertension/ccb").bp).toEqual({ systolic: -9.1, diastolic: -5.5 });
    expect(e("dyslipidaemia/statin-high").ldlPercent).toEqual({ min: 50, max: null });
    expect(e("dyslipidaemia/statin-moderate").ldlPercent).toEqual({ min: 30, max: 49 });
  });

  test("the two-drug blood pressure start has no estimate because none was verified", () => {
    const entry = TREATMENT_EFFECTS["hypertension/dual-start"];
    expect(entry.estimate).toBeUndefined();
    expect(entry.unknownReason).toMatch(/verified|combination/i);
  });
});

describe("type 2 diabetes: HbA1c", () => {
  const g = guideline("type2-diabetes");
  const run = (hba1c, date = daysAgo(20)) => compareRegimens({ guideline: g, baselines: { hba1c: hba1c == null ? null : { value: hba1c, date } }, now: NOW });

  test("goal is HbA1c under 7%", () => {
    expect(HBA1C_GOAL).toBe(7);
    expect(run(8).goal.text).toMatch(/under 7%/);
  });

  test("empagliflozin add-on from 8.5%: 7.81 on average, 7.69 to 7.93 across the published interval; not likely to reach 7", () => {
    const i = item(run(8.5), "sglt2-add-on");
    expect(i.expectedChange).toMatchObject({ mean: -0.69, best: -0.81, worst: -0.57 });
    expect(i.projected.mean).toBeCloseTo(7.81, 2);
    expect(i.projected.best).toBeCloseTo(7.69, 2);
    expect(i.projected.worst).toBeCloseTo(7.93, 2);
    expect(i.goal.status).toBe("misses");
  });

  test("from 7.4%: 6.71 (6.59 to 6.83), under 7 even at the weak end of the interval for the average, so the average reaches the goal", () => {
    const i = item(run(7.4), "sglt2-add-on");
    expect(i.projected.mean).toBeCloseTo(6.71, 2);
    expect(i.projected.worst).toBeCloseTo(6.83, 2);
    expect(i.goal.status).toBe("reaches");
  });

  test("from 7.6%: 6.79 to 7.03 straddles 7, so the average is close to the goal", () => {
    expect(item(run(7.6), "sglt2-add-on").goal.status).toBe("straddles");
  });

  test("metformin has only an approximate average and no interval: the average can reach 7 but the text says no interval was published", () => {
    const i = item(run(7.8), "metformin-first-line");
    expect(i.expectedChange.approximate).toBe(true);
    expect(i.projected.mean).toBeCloseTo(6.8, 2);
    expect(i.projected.best).toBeUndefined();
    expect(i.goal.status).toBe("reaches");
    expect(i.goal.text).toMatch(/no interval was published/);
    expect(item(run(9), "metformin-first-line").goal.status).toBe("misses");
    // with no published interval the reason must not talk about one
    const noInterval = item(run(9), "metformin-first-line").goal.text;
    expect(noInterval).toMatch(/average is not under 7%/);
    expect(noInterval).not.toMatch(/interval/);
    expect(item(run(8.5), "sglt2-add-on").goal.text).toMatch(/strong end of its published interval/);
  });

  test("an estimate states what it was measured on and where it comes from", () => {
    const i = item(run(8), "sglt2-add-on");
    expect(i.estimate.basis).toMatch(/added to metformin/i);
    expect(i.estimate.source.name).toMatch(/Mearns/);
    expect(i.estimate.caveats.join(" ")).toMatch(/population average/i);
  });

  test("no HbA1c on record: nothing is projected and the missing result is named", () => {
    const r = run(null);
    expect(r.baseline).toBeNull();
    expect(r.missing).toEqual([expect.objectContaining({ name: "hba1c" })]);
    r.items.forEach((i) => {
      expect(i.projected).toBeNull();
      expect(i.goal.status).toBe("unknown");
    });
    expect(item(r, "sglt2-add-on").expectedChange.mean).toBe(-0.69);
  });

  test("an HbA1c older than a year is flagged stale but still used", () => {
    const r = run(8, daysAgo(400));
    expect(r.baseline.stale).toBe(true);
    expect(r.baseline.staleNote).toMatch(/400 days/);
    expect(item(r, "sglt2-add-on").projected).not.toBeNull();
    expect(run(8, daysAgo(30)).baseline.stale).toBe(false);
  });

  test("an HbA1c outside 3 to 20 is treated as missing, not projected", () => {
    expect(run(25).baseline).toBeNull();
    expect(run(2).baseline).toBeNull();
  });
});

describe("hypertension: blood pressure", () => {
  const g = guideline("hypertension");
  const run = (systolic, diastolic, date = daysAgo(5)) =>
    compareRegimens({ guideline: g, baselines: { bp: systolic == null ? null : { systolic, diastolic, date } }, now: NOW });

  test("goal is under 130/80", () => {
    expect(run(150, 95).goal.text).toMatch(/under 130\/80/);
  });

  test("one drug from 150/95: 140.9/89.5, not at goal; about 15.8% fewer major cardiovascular events (0.91 per 5 mmHg)", () => {
    const i = item(run(150, 95), "acei-or-arb");
    expect(i.projected.systolic).toBeCloseTo(140.9, 1);
    expect(i.projected.diastolic).toBeCloseTo(89.5, 1);
    expect(i.goal.status).toBe("misses");
    expect(i.eventReduction.low).toBeCloseTo(0.158, 2);
    expect(i.eventReduction.what).toMatch(/major cardiovascular events/i);
  });

  test("from 135/84 one drug reaches 125.9/78.5 on average (no interval was published, and the text says so)", () => {
    const i = item(run(135, 84), "thiazide-like");
    expect(i.projected.systolic).toBeCloseTo(125.9, 1);
    expect(i.projected.diastolic).toBeCloseTo(78.5, 1);
    expect(i.goal.status).toBe("reaches");
    expect(i.goal.text).toMatch(/no interval was published/);
  });

  test("reaching the systolic goal but not the diastolic one is not reaching the goal", () => {
    expect(item(run(135, 95), "ccb").goal.status).toBe("misses");
  });

  test("the three single-drug choices share one verified average, and the page says the classes were found similar", () => {
    const r = run(150, 95);
    const changes = ["acei-or-arb", "ccb", "thiazide-like"].map((id) => item(r, id).expectedChange);
    expect(new Set(changes.map((c) => `${c.systolic}/${c.diastolic}`))).toEqual(new Set(["-9.1/-5.5"]));
    expect(item(r, "ccb").estimate.caveats.join(" ")).toMatch(/similar/i);
  });

  test("the two-drug start gets no number, and says it could not be verified", () => {
    const i = item(run(170, 100), "dual-start");
    expect(i.estimate).toBeNull();
    expect(i.projected).toBeNull();
    expect(i.eventReduction).toBeNull();
    expect(i.goal.status).toBe("unknown");
    expect(i.unknownReason).toMatch(/verified|combination/i);
  });

  test("a projection below 110 systolic gets no event estimate, because the evidence does not cover it", () => {
    const i = item(run(118, 85), "ccb");
    expect(i.projected.systolic).toBeCloseTo(108.9, 1);
    expect(i.eventReduction).toBeNull();
    expect(i.notes.join(" ")).toMatch(/110/);
  });

  test("missing blood pressure: nothing projected; either half missing counts as missing", () => {
    const r = run(null);
    expect(r.missing).toEqual([expect.objectContaining({ name: "bloodPressure" })]);
    expect(compareRegimens({ guideline: g, baselines: { bp: { systolic: 150, diastolic: null, date: daysAgo(1) } }, now: NOW }).baseline).toBeNull();
  });
});

describe("dyslipidaemia: LDL cholesterol", () => {
  const g = guideline("dyslipidaemia");
  const run = (ldl, date = daysAgo(30)) => compareRegimens({ guideline: g, baselines: { ldl: ldl == null ? null : { value: ldl, date } }, now: NOW });

  test("moderate-intensity statin from LDL 160: a fall of 30 to 49%, to 82 to 112; about 27% to 40% fewer major vascular events", () => {
    const i = item(run(160), "statin-moderate");
    expect(i.expectedChange.percent).toEqual({ min: 30, max: 49 });
    expect(i.projected.best).toBeCloseTo(81.6, 0);
    expect(i.projected.worst).toBeCloseTo(112, 0);
    expect(i.eventReduction.low).toBeCloseTo(0.265, 2);
    expect(i.eventReduction.high).toBeCloseTo(0.396, 2);
    expect(i.eventReduction.what).toMatch(/major vascular events/i);
  });

  test("high-intensity statin is 'at least 50%': LDL of at most 80, and at least about 40% fewer events", () => {
    const i = item(run(160), "statin-high");
    expect(i.expectedChange.percent).toEqual({ min: 50, max: null });
    expect(i.projected.atMost).toBeCloseTo(80, 0);
    expect(i.projected.best).toBeUndefined();
    expect(i.eventReduction.low).toBeCloseTo(0.402, 2);
    expect(i.eventReduction.high).toBeNull();
  });

  test("there is no LDL goal line, so no goal status is claimed", () => {
    expect(item(run(160), "statin-high").goal.status).toBe("not_assessed");
  });

  test("no LDL on record: nothing projected, the percentage fall is still shown", () => {
    const r = run(null);
    expect(r.missing).toEqual([expect.objectContaining({ name: "ldl" })]);
    expect(item(r, "statin-high").projected).toBeNull();
    expect(item(r, "statin-high").expectedChange.percent.min).toBe(50);
  });
});

describe("what every result says", () => {
  test("population averages only, and no clinician review", () => {
    const r = compareRegimens({ guideline: guideline("type2-diabetes"), baselines: { hba1c: { value: 8, date: daysAgo(1) } }, now: NOW });
    expect(r.disclaimer).toMatch(/average/i);
    expect(r.disclaimer).toMatch(/not a prediction for this patient/i);
    expect(r.disclaimer).toMatch(/not been reviewed by a clinician/i);
  });

  test("a guideline outside the three is refused", () => {
    expect(() => compareRegimens({ guideline: guideline("asthma"), baselines: {}, now: NOW })).toThrow(/no verified/i);
  });

  test("a regimen that is not in the data (for example added to the library later) has no estimate rather than a guess", () => {
    const custom = { ...guideline("hypertension"), regimens: [{ id: "new-regimen", label: "New", drugs: [{ drugName: "X", dose: "1 mg" }] }] };
    const r = compareRegimens({ guideline: custom, baselines: { bp: { systolic: 150, diastolic: 95, date: daysAgo(1) } }, now: NOW });
    expect(r.items[0].estimate).toBeNull();
    expect(r.items[0].unknownReason).toMatch(/no verified/i);
  });
});

describe("event estimate wording", () => {
  test("carries the outcome name on its own so the page can word it", () => {
    const bp = item(compareRegimens({ guideline: guideline("hypertension"), baselines: { bp: { systolic: 150, diastolic: 95, date: daysAgo(1) } }, now: NOW }), "ccb");
    expect(bp.eventReduction.outcome).toBe("major cardiovascular events");
    const ldl = item(compareRegimens({ guideline: guideline("dyslipidaemia"), baselines: { ldl: { value: 160, date: daysAgo(1) } }, now: NOW }), "statin-high");
    expect(ldl.eventReduction.outcome).toBe("major vascular events");
    expect(ldl.eventReduction.isLowerBound).toBe(true);
    expect(bp.eventReduction.isLowerBound).toBeUndefined();
  });
});

describe("review fixes", () => {
  const hg = guideline("hypertension");
  const dl = guideline("dyslipidaemia");
  const dm = guideline("type2-diabetes");
  const bp = (systolic, diastolic, extra = {}) => compareRegimens({ guideline: hg, baselines: { bp: { systolic, diastolic, date: daysAgo(2) } }, now: NOW, ...extra });
  const a1c = (value, extra = {}) => compareRegimens({ guideline: dm, baselines: { hba1c: { value, date: daysAgo(2) } }, now: NOW, ...extra });
  const norm = (x) => x.toLowerCase().replace(/\s+/g, " ").trim();

  describe("wording describes the average, not the patient", () => {
    test("no goal wording predicts this patient", () => {
      const texts = [a1c(7.4), a1c(9), bp(150, 95)].flatMap((r) => r.items.map((i) => i.goal.text)).join(" ");
      expect(texts).not.toMatch(/likely|probably|will /i);
      expect(item(bp(150, 95), "ccb").goal.text).toMatch(/The average is not under 130\/80/);
    });
  });

  describe("regimens are matched by what they contain, not only by id", () => {
    const withDrugs = (id, drugs) => ({ ...hg, regimens: [{ id, label: "Edited", drugs }] });
    const run = (g) => compareRegimens({ guideline: g, baselines: { bp: { systolic: 150, diastolic: 95, date: daysAgo(1) } }, now: NOW });

    test("an edited regimen that keeps the id but changes the drug gets no estimate", () => {
      const r = run(withDrugs("ccb", [{ drugName: "Nifedipine", dose: "30 mg" }]));
      expect(r.items[0].estimate).toBeNull();
      expect(r.items[0].unknownReason).toMatch(/differ/i);
    });

    test("a changed dose of the same drug also gets no estimate", () => {
      expect(run(withDrugs("ccb", [{ drugName: "Amlodipine", dose: "10 mg" }])).items[0].estimate).toBeNull();
    });

    test("the verified drug and dose (any capitalisation or spacing) keeps its estimate", () => {
      expect(run(withDrugs("ccb", [{ drugName: "  amlodipine ", dose: "5  MG" }])).items[0].estimate).not.toBeNull();
    });

    test("every verified estimate records the drugs it was measured on, and they are the guideline's drugs", () => {
      Object.entries(TREATMENT_EFFECTS)
        .filter(([, e]) => e.estimate)
        .forEach(([key, e]) => {
          expect(Array.isArray(e.estimate.verifiedFor) && e.estimate.verifiedFor.length > 0).toBe(true);
          const [gid, rid] = key.split("/");
          const regimen = guideline(gid).regimens.find((r) => r.id === rid);
          const names = regimen.drugs.map((d) => norm(`${d.drugName} ${d.dose}`)).sort();
          expect(e.estimate.verifiedFor.map(norm).sort()).toEqual(names);
        });
    });
  });

  describe("the average fall is not applied where it does not belong", () => {
    test("every result states that the starting value is taken as untreated", () => {
      expect(a1c(8).assumptions.join(" ")).toMatch(/without these drugs|already takes treatment/i);
    });

    test("a patient already taking the drug gets no projection for that regimen, and the reason", () => {
      const r = a1c(7.5, { currentMedications: ["Metformin"] });
      const met = item(r, "metformin-first-line");
      expect(met.projected).toBeNull();
      expect(met.eventReduction).toBeNull();
      expect(met.goal.status).toBe("unknown");
      expect(met.notes.join(" ")).toMatch(/already takes metformin/i);
      expect(met.expectedChange.mean).toBe(-1);
      expect(item(r, "sglt2-add-on").projected).not.toBeNull();
    });

    test("matching is by drug name, ignoring dose and case", () => {
      const r = compareRegimens({ guideline: dl, baselines: { ldl: { value: 160, date: daysAgo(1) } }, currentMedications: ["atorvastatin 20 mg"], now: NOW });
      expect(item(r, "statin-high").projected).toBeNull();
      expect(item(r, "statin-moderate").projected).toBeNull();
    });

    test("a patient already at goal gets no projection", () => {
      const r = a1c(6.4);
      r.items.forEach((i) => {
        expect(i.projected).toBeNull();
        expect(i.goal.status).toBe("unknown");
        expect(i.notes.join(" ")).toMatch(/already under 7%/i);
      });
      expect(bp(119, 70).items.every((i) => i.projected === null)).toBe(true);
      expect(item(bp(119, 70), "ccb").notes.join(" ")).toMatch(/already under 130\/80/i);
    });

    test("only a baseline that is not already at goal is projected (125/85 still is, since diastolic is above 80)", () => {
      const i = item(bp(125, 85), "ccb");
      expect(i.projected.systolic).toBeCloseTo(115.9, 1);
      expect(i.projected.diastolic).toBeCloseTo(79.5, 1);
    });

    test("a projection that would fall below a plausible level is withheld", () => {
      const low = compareRegimens({ guideline: hg, baselines: { bp: { systolic: 98, diastolic: 85, date: daysAgo(1) } }, now: NOW });
      expect(item(low, "ccb").projected).toBeNull();
      expect(item(low, "ccb").notes.join(" ")).toMatch(/plausible/i);
      expect(item(a1c(4.0), "sglt2-add-on").projected).toBeNull();
    });
  });

  describe("LDL is a guideline band, not a trial result", () => {
    const r = compareRegimens({ guideline: dl, baselines: { ldl: { value: 160, date: daysAgo(1) } }, now: NOW });
    test("each LDL card says so on the card, not only in the details", () => {
      r.items.forEach((i) => {
        expect(i.notes.join(" ")).toMatch(/guideline's definition of this statin intensity/i);
        expect(i.notes.join(" ")).toMatch(/not a result measured for this drug and dose/i);
      });
    });
    test("the estimate is marked as a band", () => {
      expect(item(r, "statin-moderate").estimate.isBand).toBe(true);
      expect(item(a1c(8), "sglt2-add-on").estimate.isBand).toBe(false);
    });
  });

  describe("a bad or missing date never switches the stale flag off silently", () => {
    test.each([[undefined], [null], ["garbage"], [new Date(NOW.getTime() + 5 * 86_400_000)]])("date %p: the baseline is treated as missing", (date) => {
      const r = compareRegimens({ guideline: dm, baselines: { hba1c: { value: 8, date } }, now: NOW });
      expect(r.baseline).toBeNull();
      expect(r.missing[0].name).toBe("hba1c");
    });
  });
});
