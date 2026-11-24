const { applyChange, defaultSettings, careGapOverrides, ADJUSTABLE_RULES, BOUNDS } = require("../utils/riskThresholds");
const { CARE_GAP_RULES } = require("../data/careGapRules");

const change = (patch, current = defaultSettings()) => applyChange(current, { reason: "clinic review", ...patch });
const messages = (result) => result.errors.join(" | ");

describe("defaults", () => {
  test("equal the shipped constants, so behaviour is unchanged until someone edits", () => {
    const d = defaultSettings();
    for (const key of ["diabetes", "heart", "kidney"]) expect(d.bands[key]).toEqual({ mediumFrom: 0.3, highFrom: 0.6 });
    expect(d.careGapIntervals).toEqual({});
    expect(d.followUpWindowDays).toBe(90);
    expect(d.version).toBe(0);
  });

  test("only interval rules can be adjusted, with their shipped defaults", () => {
    for (const rule of CARE_GAP_RULES) {
      expect(Object.hasOwn(ADJUSTABLE_RULES, rule.id)).toBe(rule.evaluator === "interval");
    }
    expect(ADJUSTABLE_RULES["hba1c-monitoring"]).toBe(183);
    expect(ADJUSTABLE_RULES["bp-measured"]).toBe(183);
  });

  test("a stage-aware rule's default is its base interval (365 days, for an eGFR of 45 or more)", () => {
    const rule = CARE_GAP_RULES.find((r) => r.id === "egfr-declining-recheck");
    expect(rule.stageIntervals.map((s) => [s.whenEgfrBelow, s.maxIntervalDays])).toEqual([[30, 91], [45, 183]]);
    expect(ADJUSTABLE_RULES["egfr-declining-recheck"]).toBe(365);
  });
});

describe("band bounds", () => {
  test.each([
    [{ mediumFrom: 0.1, highFrom: 0.3 }, true],
    [{ mediumFrom: 0.5, highFrom: 0.9 }, true],
    [{ mediumFrom: 0.5, highFrom: 0.6 }, true],
    [{ mediumFrom: 0.25, highFrom: 0.55 }, true],
    [{ mediumFrom: 0.09, highFrom: 0.6 }, false],
    [{ mediumFrom: 0.51, highFrom: 0.9 }, false],
    [{ mediumFrom: 0.3, highFrom: 0.29 }, false],
    [{ mediumFrom: 0.3, highFrom: 0.91 }, false],
    [{ mediumFrom: 0.3, highFrom: 0.39 }, false],
    [{ mediumFrom: 0.5, highFrom: 0.59 }, false],
    [{ mediumFrom: 0.3, highFrom: 0.3 }, false],
    [{ mediumFrom: 0.255, highFrom: 0.6 }, false],
  ])("diabetes band %j accepted: %s", (band, ok) => {
    const result = change({ bands: { diabetes: band } });
    expect(result.errors.length === 0).toBe(ok);
    if (ok) expect(result.settings.bands.diabetes).toEqual(band);
  });

  test("a partial band is merged with the current one and the merged pair is checked", () => {
    expect(messages(change({ bands: { heart: { highFrom: 0.35 } } }))).toMatch(/highFrom must be at least 0.1 above mediumFrom/);
    expect(change({ bands: { heart: { mediumFrom: 0.2 } } }).settings.bands.heart).toEqual({ mediumFrom: 0.2, highFrom: 0.6 });
  });

  test("rejects non-numbers, strings, NaN, unknown conditions and unknown fields", () => {
    expect(messages(change({ bands: { diabetes: { mediumFrom: "0.2", highFrom: 0.6 } } }))).toMatch(/mediumFrom must be a number/);
    expect(messages(change({ bands: { diabetes: { mediumFrom: Number.NaN, highFrom: 0.6 } } }))).toMatch(/mediumFrom must be a number/);
    expect(messages(change({ bands: { hypertension: { mediumFrom: 0.2, highFrom: 0.6 } } }))).toMatch(/no model band/);
    expect(messages(change({ bands: { diabetes: { low: 0.2 } } }))).toMatch(/unknown field low/);
    expect(messages(change({ bands: [] }))).toMatch(/bands must be an object/);
    expect(messages(change({ bands: { diabetes: 3 } }))).toMatch(/must be an object/);
  });

  test("every bad value is reported at once, with the bound named", () => {
    const text = messages(change({ bands: { diabetes: { mediumFrom: 0.05, highFrom: 0.95 }, kidney: { mediumFrom: 0.4, highFrom: 0.45 } } }));
    expect(text).toMatch(/diabetes band: mediumFrom must be between 0.1 and 0.5/);
    expect(text).toMatch(/diabetes band: highFrom must be between 0.3 and 0.9/);
    expect(text).toMatch(/kidney band: highFrom must be at least 0.1 above mediumFrom/);
  });
});

describe("care-gap interval bounds", () => {
  test.each([
    ["hba1c-monitoring", 30, true],
    ["hba1c-monitoring", 366, true],
    ["hba1c-monitoring", 367, false],
    ["hba1c-monitoring", 29, false],
    ["uacr-annual", 730, true],
    ["uacr-annual", 731, false],
    ["lipids-annual", 120, true],
    ["bp-measured", 366, true],
    ["bp-measured", 367, false],
    ["bp-measured", 800, false],
    ["egfr-declining-recheck", 30, true],
    ["egfr-declining-recheck", 730, true],
    ["egfr-declining-recheck", 731, false],
    ["hba1c-monitoring", 90.5, false],
    ["hba1c-monitoring", "90", false],
  ])("%s at %p accepted: %s", (ruleId, days, ok) => {
    const result = change({ careGapIntervals: { [ruleId]: days } });
    expect(result.errors.length === 0).toBe(ok);
  });

  test("rejects unknown rules and the rule that has no interval", () => {
    expect(messages(change({ careGapIntervals: { nonsense: 100 } }))).toMatch(/not a rule whose interval can be changed/);
    expect(messages(change({ careGapIntervals: { "bp-uncontrolled": 100 } }))).toMatch(/not a rule whose interval can be changed/);
    expect(messages(change({ careGapIntervals: { nonsense: null } }))).toMatch(/not a rule/);
  });

  test("the error names the ceiling (twice the default, never above 730)", () => {
    expect(messages(change({ careGapIntervals: { "hba1c-monitoring": 400 } }))).toMatch(/between 30 and 366 days/);
    expect(messages(change({ careGapIntervals: { "egfr-annual": 800 } }))).toMatch(/between 30 and 730 days/);
    expect(messages(change({ careGapIntervals: { "bp-measured": 400 } }))).toMatch(/between 30 and 366 days \(the default is 183/);
    expect(messages(change({ careGapIntervals: { "egfr-declining-recheck": 800 } }))).toMatch(/between 30 and 730 days \(the default is 365/);
  });

  test("null removes an override and the overrides become evaluateCareGaps options", () => {
    const set = change({ careGapIntervals: { "hba1c-monitoring": 120 } }).settings;
    expect(careGapOverrides(set)).toEqual({ "hba1c-monitoring": { maxIntervalDays: 120 } });
    const cleared = change({ careGapIntervals: { "hba1c-monitoring": null } }, set).settings;
    expect(cleared.careGapIntervals).toEqual({});
  });
});

describe("follow-up window, reason and no-op changes", () => {
  const sixty = { ...defaultSettings(), followUpWindowDays: 60 };

  test.each([[30, true], [730, true], [29, false], [731, false], [90.5, false], ["90", false]])("window %p accepted: %s", (days, ok) => {
    expect(change({ followUpWindowDays: days }, sixty).errors.length === 0).toBe(ok);
  });

  test("a reason is required, trimmed and bounded", () => {
    const bands = { heart: { mediumFrom: 0.2 } };
    expect(messages(applyChange(defaultSettings(), { bands }))).toMatch(/reason is required/);
    expect(messages(applyChange(defaultSettings(), { reason: "  ", bands }))).toMatch(/reason is required/);
    expect(messages(applyChange(defaultSettings(), { reason: "x".repeat(BOUNDS.reason.max + 1), bands }))).toMatch(/reason is required/);
  });

  test("a change that equals the current settings is refused", () => {
    expect(messages(change({ bands: { heart: { mediumFrom: 0.3, highFrom: 0.6 } } }))).toMatch(/nothing to change/);
  });

  test("unknown top-level fields are refused", () => {
    expect(messages(change({ role: "ADMIN", bands: { heart: { mediumFrom: 0.2 } } }))).toMatch(/unknown field role/);
  });

  test("does not mutate the settings it was given", () => {
    const current = defaultSettings();
    const copy = JSON.parse(JSON.stringify(current));
    change({ bands: { heart: { mediumFrom: 0.2 } } }, current);
    expect(current).toEqual(copy);
  });
});
