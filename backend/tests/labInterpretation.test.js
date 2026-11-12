const { interpretLabs, latestByTest } = require("../utils/labInterpretation");
const { RULES } = require("../data/labPatterns");

const NOW = new Date("2026-10-01T00:00:00Z");
let seq = 0;
const result = (testCode, value, flag, extra = {}) => ({
  id: (seq += 1),
  testCode,
  testName: `${testCode} name`,
  value,
  unit: "u",
  flag,
  refHigh: null,
  reportDate: "2026-09-25T00:00:00Z",
  ...extra,
});
const ids = (results) => interpretLabs(results, { now: NOW }).map((p) => p.id);
const find = (results, id) => interpretLabs(results, { now: NOW }).find((p) => p.id === id);

describe("rule table integrity", () => {
  test("every rule has an id, title, tests, rationale and source", () => {
    const seen = new Set();
    for (const rule of RULES) {
      expect(seen.has(rule.id)).toBe(false);
      seen.add(rule.id);
      expect(rule.title).toBeTruthy();
      expect(rule.suggestedTests.length).toBeGreaterThan(0);
      expect(rule.rationale).toBeTruthy();
      expect(rule.basis).toBeTruthy();
      expect(["urgent", "soon", "routine"].includes(rule.urgency) || typeof rule.urgency === "function").toBe(true);
    }
  });
});

describe("what is looked at", () => {
  test("normal results trigger nothing", () => {
    expect(ids([result("HB", 14, "NORMAL"), result("MCV", 90, "NORMAL"), result("K", 4.2, "NORMAL")])).toEqual([]);
    expect(ids([])).toEqual([]);
  });

  test("only the newest result per test counts", () => {
    const old = result("K", 6.8, "CRITICAL_HIGH", { reportDate: "2026-01-01T00:00:00Z" });
    const recent = result("K", 4.1, "NORMAL", { reportDate: "2026-09-01T00:00:00Z" });
    expect(ids([old, recent])).toEqual([]);
    expect(ids([recent, old])).toEqual([]);
    expect(latestByTest([old, recent]).get("K").value).toBe(4.1);
  });

  test("results with no reference (children) are not interpreted", () => {
    expect(ids([result("HB", 9, "NO_REFERENCE")])).toEqual([]);
  });

  test("findings carry the value, flag and date, and old results are marked stale", () => {
    const [p] = interpretLabs([result("TSH", 9.1, "HIGH", { reportDate: "2026-03-01T00:00:00Z" })], { now: NOW });
    expect(p.findings).toEqual([expect.objectContaining({ testCode: "TSH", value: 9.1, flag: "HIGH", stale: true })]);
    const [fresh] = interpretLabs([result("TSH", 9.1, "HIGH")], { now: NOW });
    expect(fresh.findings[0].stale).toBe(false);
  });
});

describe("anaemia", () => {
  test("low Hb with low MCV is microcytic and points to iron studies and thalassaemia", () => {
    const p = find([result("HB", 9.5, "LOW"), result("MCV", 70, "LOW")], "anaemia-microcytic");
    expect(p.suggestedTests.join(" ")).toMatch(/Ferritin/);
    expect(p.suggestedTests.join(" ")).toMatch(/thalassaemia/);
    expect(p.findings.map((f) => f.testCode)).toEqual(["HB", "MCV"]);
  });

  test("low Hb with high MCV is macrocytic and points to B12 and folate", () => {
    expect(ids([result("HB", 9, "LOW"), result("MCV", 110, "HIGH")])).toEqual(["anaemia-macrocytic"]);
  });

  test("low Hb with normal MCV is normocytic", () => {
    expect(ids([result("HB", 9, "LOW"), result("MCV", 90, "NORMAL")])).toEqual(["anaemia-normocytic"]);
  });

  test("low Hb without MCV asks for the indices instead of guessing", () => {
    expect(ids([result("HB", 9, "LOW")])).toEqual(["anaemia-no-indices"]);
  });

  test("exactly one anaemia pattern fits at a time", () => {
    for (const mcv of [[70, "LOW"], [90, "NORMAL"], [110, "HIGH"], null]) {
      const results = [result("HB", 9, "LOW"), ...(mcv ? [result("MCV", mcv[0], mcv[1])] : [])];
      expect(ids(results).filter((id) => id.startsWith("anaemia"))).toHaveLength(1);
    }
  });
});

describe("liver, kidney and electrolytes", () => {
  test("raised ALT suggests hepatitis serology and an ultrasound", () => {
    const p = find([result("ALT", 180, "HIGH")], "hepatocellular");
    expect(p.suggestedTests.join(" ")).toMatch(/hepatitis B surface antigen and hepatitis C/i);
    expect(p.suggestedTests.join(" ")).toMatch(/ultrasound/);
  });

  test("raised ALP is a cholestatic pattern", () => {
    expect(ids([result("ALP", 400, "HIGH")])).toEqual(["cholestatic"]);
  });

  test("raised creatinine asks for a repeat and a urine ACR", () => {
    const p = find([result("CREAT", 2.4, "HIGH")], "raised-creatinine");
    expect(p.suggestedTests.join(" ")).toMatch(/Repeat creatinine/);
    expect(p.suggestedTests.join(" ")).toMatch(/albumin-to-creatinine/);
  });

  test("high potassium is urgent from 6.0 and otherwise soon", () => {
    expect(find([result("K", 6.2, "HIGH", { refHigh: 5 })], "hyperkalaemia").urgency).toBe("urgent");
    expect(find([result("K", 5.4, "HIGH", { refHigh: 5 })], "hyperkalaemia").urgency).toBe("soon");
    expect(find([result("K", 5.4, "HIGH")], "hyperkalaemia").suggestedTests.join(" ")).toMatch(/haemolysis/);
  });

  test("low potassium and low sodium escalate at their thresholds", () => {
    expect(find([result("K", 2.8, "LOW")], "hypokalaemia").urgency).toBe("urgent");
    expect(find([result("K", 3.3, "LOW")], "hypokalaemia").urgency).toBe("soon");
    expect(find([result("NA", 118, "CRITICAL_LOW")], "hyponatraemia").urgency).toBe("urgent");
    expect(find([result("NA", 131, "LOW")], "hyponatraemia").urgency).toBe("soon");
  });

  test("calcium rules ask for the albumin-corrected value", () => {
    expect(find([result("CA", 11.5, "HIGH")], "hypercalcaemia").suggestedTests.join(" ")).toMatch(/Albumin-corrected/);
    expect(find([result("CA", 7.5, "LOW")], "hypocalcaemia").suggestedTests.join(" ")).toMatch(/Vitamin D/);
    expect(find([result("CA", 14.5, "CRITICAL_HIGH")], "hypercalcaemia").urgency).toBe("urgent");
  });
});

describe("endocrine, cardiac and coagulation", () => {
  test("raised TSH asks for free T4 and warns against treating a mild rise at once", () => {
    const p = find([result("TSH", 7, "HIGH")], "high-tsh");
    expect(p.suggestedTests.join(" ")).toMatch(/Free T4/);
    expect(p.suggestedTests.join(" ")).toMatch(/6-12 weeks/);
  });

  test("low TSH asks for free T4 and T3", () => {
    expect(find([result("TSH", 0.05, "LOW")], "low-tsh").suggestedTests.join(" ")).toMatch(/Free T4 and free T3/);
  });

  test("a glucose or HbA1c in the diabetes range asks for confirmation and complication screening", () => {
    const p = find([result("HBA1C", 7.2, "HIGH"), result("GLU_F", 150, "HIGH")], "diabetes-range");
    expect(p).toBeDefined();
    expect(p.findings.map((f) => f.testCode)).toEqual(["GLU_F", "HBA1C"]);
    expect(p.suggestedTests.join(" ")).toMatch(/Confirm/);
    expect(p.suggestedTests.join(" ")).toMatch(/Retinal/);
  });

  test("very high triglycerides are urgent because of pancreatitis risk", () => {
    expect(find([result("TG", 650, "HIGH")], "lipids-high").urgency).toBe("urgent");
    expect(find([result("TG", 250, "HIGH")], "lipids-high").urgency).toBe("routine");
  });

  test("a raised troponin is always urgent and starts with an ECG", () => {
    const p = find([result("TROP", 0.9, "CRITICAL_HIGH")], "troponin");
    expect(p.urgency).toBe("urgent");
    expect(p.suggestedTests[0]).toMatch(/ECG/);
  });

  test("a raised INR escalates from 4.5", () => {
    expect(find([result("INR", 5.2, "CRITICAL_HIGH")], "raised-inr").urgency).toBe("urgent");
    expect(find([result("INR", 3.4, "HIGH")], "raised-inr").urgency).toBe("soon");
  });

  test("high CRP is routine unless very high", () => {
    expect(find([result("CRP", 40, "HIGH")], "inflammation").urgency).toBe("routine");
    expect(find([result("CRP", 150, "HIGH")], "inflammation").urgency).toBe("soon");
  });
});

describe("glucose: diabetes, prediabetes and hypoglycaemia are different things", () => {
  test("prediabetes is not labelled diabetes", () => {
    expect(ids([result("GLU_F", 108, "HIGH")])).toEqual(["prediabetes-range"]);
    expect(ids([result("HBA1C", 6.0, "HIGH")])).toEqual(["prediabetes-range"]);
    expect(find([result("HBA1C", 6.0, "HIGH")], "prediabetes-range").suggestedTests.join(" ")).toMatch(/Repeat HbA1c/);
  });

  test("the diabetes thresholds are 126 mg/dL fasting, 6.5% HbA1c and 200 mg/dL random", () => {
    expect(ids([result("GLU_F", 125, "HIGH")])).toEqual(["prediabetes-range"]);
    expect(ids([result("GLU_F", 126, "HIGH")])).toEqual(["diabetes-range"]);
    expect(ids([result("HBA1C", 6.4, "HIGH")])).toEqual(["prediabetes-range"]);
    expect(ids([result("HBA1C", 6.5, "HIGH")])).toEqual(["diabetes-range"]);
    expect(ids([result("GLU_R", 150, "HIGH")])).toEqual([]); // above the random range, below any diagnostic value
    expect(ids([result("GLU_R", 200, "HIGH")])).toEqual(["diabetes-range"]);
  });

  test("a mix reports diabetes and not also prediabetes", () => {
    expect(ids([result("GLU_F", 110, "HIGH"), result("HBA1C", 7.1, "HIGH")])).toEqual(["diabetes-range"]);
  });

  test("low glucose has its own rule, urgent below 54", () => {
    expect(find([result("GLU_F", 62, "LOW")], "hypoglycaemia").urgency).toBe("soon");
    expect(find([result("GLU_R", 48, "LOW")], "hypoglycaemia").urgency).toBe("urgent");
    expect(find([result("GLU_F", 62, "LOW")], "hypoglycaemia").suggestedTests.join(" ")).toMatch(/sulfonylureas/);
    expect(ids([result("GLU_F", 70, "NORMAL")])).toEqual([]);
  });
});

describe("critical results are always urgent", () => {
  test.each([
    [result("HB", 6.2, "CRITICAL_LOW"), "anaemia-no-indices"],
    [result("PLT", 40, "CRITICAL_LOW"), "thrombocytopenia"],
    [result("WBC", 1.5, "CRITICAL_LOW"), "leukopenia"],
    [result("CA", 13.4, "CRITICAL_HIGH", { refHigh: 10.5 }), "hypercalcaemia"],
    [result("CREAT", 8, "CRITICAL_HIGH"), "raised-creatinine"],
    [result("NA", 162, "CRITICAL_HIGH"), "hypernatraemia"],
    [result("K", 6.6, "CRITICAL_HIGH"), "hyperkalaemia"],
    [result("INR", 5.5, "CRITICAL_HIGH"), "raised-inr"],
    [result("TG", 300, "HIGH"), "lipids-high"],
  ])("%j", (r, id) => {
    const pattern = find([r], id);
    expect(pattern).toBeDefined();
    expect(pattern.urgency).toBe(r.flag.startsWith("CRITICAL") ? "urgent" : "routine");
  });

  test("the same test merely outside its range is not escalated", () => {
    expect(find([result("PLT", 120, "LOW")], "thrombocytopenia").urgency).toBe("soon");
    expect(find([result("CA", 11, "HIGH")], "hypercalcaemia").urgency).toBe("soon");
  });

  test("ALT ten times the upper limit is urgent", () => {
    expect(find([result("ALT", 600, "HIGH", { refHigh: 56 })], "hepatocellular").urgency).toBe("urgent");
    expect(find([result("ALT", 250, "HIGH", { refHigh: 56 })], "hepatocellular").urgency).toBe("soon");
    expect(find([result("ALT", 600, "HIGH")], "hepatocellular").urgency).toBe("soon"); // no limit on record: cannot judge the ratio
  });
});

describe("results from different times", () => {
  const old = "2024-06-01T00:00:00Z";

  test("haemoglobin is only paired with an MCV reported near the same time", () => {
    const p = ids([result("HB", 9, "LOW"), result("MCV", 70, "LOW", { reportDate: old })]);
    expect(p).toEqual(["anaemia-no-indices"]);
    expect(ids([result("HB", 9, "LOW"), result("MCV", 70, "LOW", { reportDate: "2026-09-20T00:00:00Z" })])).toEqual(["anaemia-microcytic"]);
    expect(ids([result("HB", 9, "LOW"), result("MCV", 70, "LOW", { reportDate: "2026-09-05T00:00:00Z" })])).toEqual(["anaemia-no-indices"]); // 20 days apart
  });

  test("a pattern resting only on old results is not urgent, and says so", () => {
    const p = find([result("TROP", 0.9, "HIGH", { reportDate: old })], "troponin");
    expect(p.urgency).toBe("soon");
    expect(p.onlyOlderResults).toBe(true);
    expect(p.findings[0].stale).toBe(true);
    expect(find([result("K", 6.4, "HIGH", { reportDate: old })], "hyperkalaemia").urgency).toBe("soon");
  });

  test("an old critical result does not force urgency, a recent one does", () => {
    expect(find([result("K", 6.8, "CRITICAL_HIGH", { reportDate: old })], "hyperkalaemia").urgency).toBe("soon");
    expect(find([result("K", 6.8, "CRITICAL_HIGH")], "hyperkalaemia").urgency).toBe("urgent");
  });

  test("a recent result keeps its urgency even when another finding in the pattern is old", () => {
    const p = find([result("ALT", 600, "HIGH", { refHigh: 56 }), result("AST", 90, "HIGH", { reportDate: old })], "hepatocellular");
    expect(p.onlyOlderResults).toBe(false);
    expect(p.urgency).toBe("urgent");
  });
});

describe("two results on the same day", () => {
  const sameDay = (value, flag, id) => result("K", value, flag, { id, reportDate: "2026-09-25T00:00:00Z" });

  test("the later entry wins, whatever order the rows arrive in", () => {
    const haemolysed = sameDay(6.9, "HIGH", 10);
    const repeat = sameDay(4.1, "NORMAL", 11);
    expect(ids([haemolysed, repeat])).toEqual([]);
    expect(ids([repeat, haemolysed])).toEqual([]);
    expect(latestByTest([haemolysed, repeat]).get("K").value).toBe(4.1);
    expect(latestByTest([repeat, haemolysed]).get("K").value).toBe(4.1);
  });

  test("and the opposite order is respected too", () => {
    expect(ids([sameDay(4.1, "NORMAL", 10), sameDay(6.9, "HIGH", 11)])).toEqual(["hyperkalaemia"]);
  });
});

describe("raised INR", () => {
  test("does not assume the patient is on warfarin", () => {
    const text = find([result("INR", 2.4, "HIGH")], "raised-inr").suggestedTests.join(" ");
    expect(text).toMatch(/If on warfarin/);
    expect(text).toMatch(/If not on an anticoagulant/);
    expect(text).toMatch(/vitamin K deficiency/);
  });
});

describe("ordering and combination", () => {
  test("several patterns come out most urgent first", () => {
    const out = ids([result("TSH", 8, "HIGH"), result("TROP", 0.8, "CRITICAL_HIGH"), result("K", 5.4, "HIGH"), result("ALT", 90, "HIGH")]);
    expect(out[0]).toBe("troponin");
    expect(out.indexOf("hyperkalaemia")).toBeLessThan(out.indexOf("high-tsh"));
    expect(out).toEqual(expect.arrayContaining(["hepatocellular", "high-tsh", "hyperkalaemia", "troponin"]));
  });

  test("the rules do not mutate their input", () => {
    const input = [result("K", 6.5, "HIGH", { refHigh: 5 })];
    const copy = JSON.parse(JSON.stringify(input));
    interpretLabs(input, { now: NOW });
    expect(input).toEqual(copy);
  });
});
