const fs = require("fs");
const path = require("path");
const { assessSeverity, DANGER_SIGN_IDS } = require("../utils/severity");

const lab = (testCode, value) => ({ testCode, value });
const run = (disease, ctx = {}) => assessSeverity(disease, { symptoms: [], dangerSigns: [], vitals: null, labs: [], ...ctx });

describe("dengue (WHO 2009)", () => {
  test("no warning signs", () => {
    const r = run("dengue", { symptoms: ["fever", "joint_pain"], labs: [lab("PLT", 180)], daysOfIllness: 2 });
    expect(r).toMatchObject({ level: "mild", label: "Dengue without warning signs", tone: "ok", phase: "Febrile phase (days 1-2)" });
  });
  test("warning signs: abdominal pain, vomiting or platelets below 100", () => {
    expect(run("dengue", { symptoms: ["abdominal_pain"] }).label).toBe("Dengue with warning signs");
    const r = run("dengue", { labs: [lab("PLT", 70)], daysOfIllness: 5 });
    expect(r.level).toBe("warning");
    expect(r.phase).toMatch(/Critical phase/);
    expect(r.criteria.find((x) => x.text.startsWith("Platelets below 100")).met).toBe(true);
  });
  test("severe: shock, severe bleeding or very high ALT", () => {
    expect(run("dengue", { vitals: { systolicBp: 82 } }).label).toBe("Severe dengue");
    expect(run("dengue", { dangerSigns: ["bleeding"] }).tone).toBe("danger");
    expect(run("dengue", { labs: [lab("ALT", 1200)] }).level).toBe("severe");
  });
  test("lists what could not be checked", () => {
    expect(run("dengue").notChecked).toEqual(expect.arrayContaining(["Shock: systolic BP below 90 mmHg", "Platelets below 100 x10^3/uL"]));
  });
});

describe("malaria (WHO severe criteria)", () => {
  test("uncomplicated without any criterion", () => {
    expect(run("malaria", { symptoms: ["fever", "chills"], labs: [lab("HB", 12)] }).label).toBe("Uncomplicated malaria");
  });
  test.each([
    [{ dangerSigns: ["confusion"] }],
    [{ labs: [lab("HB", 6.2)] }],
    [{ labs: [lab("GLU_R", 35)] }],
    [{ symptoms: ["yellowish_skin"] }],
    [{ vitals: { spo2: 89 } }],
  ])("severe with %j", (ctx) => {
    expect(run("malaria", ctx).label).toBe("Severe malaria");
  });
});

describe("pneumonia (CURB-65)", () => {
  test("scores each item and says which were not available", () => {
    const r = run("pneumonia", { age: 70, vitals: { respiratoryRate: 32, systolicBp: 85, diastolicBp: 55 }, dangerSigns: ["confusion"], labs: [lab("BUN", 25)] });
    expect(r.score).toEqual({ name: "CURB-65", value: 5, max: 5, incomplete: false });
    expect(r.level).toBe("severe");
    const partial = run("pneumonia", { age: 40, vitals: { respiratoryRate: 20 } });
    expect(partial.score.value).toBe(0);
    expect(partial.score.incomplete).toBe(true);
    expect(partial.notChecked).toEqual(expect.arrayContaining(["Urea above 19 mg/dL (BUN, about 7 mmol/L)"]));
  });
  test("2 is moderate", () => {
    expect(run("pneumonia", { age: 70, vitals: { respiratoryRate: 31 } }).level).toBe("moderate");
  });
});

describe("other diseases", () => {
  test("typhoid: complicated with perforation signs; the XDR note is always there", () => {
    expect(run("typhoid").label).toBe("Uncomplicated typhoid");
    expect(run("typhoid").note).toMatch(/XDR/);
    expect(run("typhoid", { dangerSigns: ["severe_abdominal_pain"] }).label).toBe("Complicated typhoid");
    expect(run("typhoid", { daysOfIllness: 15 }).phase).toMatch(/Second week/);
  });
  test("viral hepatitis: liver-failure risk from INR or confusion", () => {
    expect(run("viral_hepatitis", { labs: [lab("INR", 1.2)] }).label).toBe("Mild acute hepatitis");
    expect(run("viral_hepatitis", { labs: [lab("INR", 1.8)] }).label).toBe("Possible acute liver failure");
    expect(run("viral_hepatitis", { dangerSigns: ["pregnant"] }).level).toBe("moderate");
  });
  test("gastroenteritis: WHO dehydration", () => {
    expect(run("gastroenteritis").label).toBe("No signs of dehydration");
    expect(run("gastroenteritis", { symptoms: ["sunken_eyes"] }).label).toBe("Some dehydration");
    expect(run("gastroenteritis", { vitals: { systolicBp: 80 } }).label).toBe("Severe dehydration");
  });
  test("UTI: kidney infection, complicated, or uncomplicated", () => {
    expect(run("uti", { gender: "FEMALE" }).label).toBe("Uncomplicated cystitis");
    expect(run("uti", { gender: "MALE" }).label).toBe("Complicated urinary tract infection");
    expect(run("uti", { symptoms: ["fever", "back_pain"] }).label).toMatch(/pyelonephritis/);
    expect(run("uti", { chronic: "Type 2 diabetes" }).level).toBe("moderate");
  });
  test("TB: drug-resistance risk and severe disease", () => {
    expect(run("tuberculosis").label).toBe("Suspected drug-susceptible TB");
    expect(run("tuberculosis", { dangerSigns: ["previous_tb"] }).label).toBe("TB with drug-resistance risk");
    expect(run("tuberculosis", { symptoms: ["blood_in_sputum"], vitals: { spo2: 88 } }).level).toBe("severe");
  });
  test("common cold: influenza-like illness and chest involvement", () => {
    expect(run("common_cold", { symptoms: ["runny_nose"] }).label).toBe("Common cold");
    expect(run("common_cold", { symptoms: ["fever_high", "muscle_pain"] }).label).toBe("Influenza-like illness");
    expect(run("common_cold", { vitals: { spo2: 91 } }).label).toBe("Possible lower respiratory infection");
  });
  test("asthma attack severity (GINA)", () => {
    expect(run("asthma").label).toBe("Mild to moderate asthma");
    expect(run("asthma", { vitals: { respiratoryRate: 28 } }).label).toBe("Severe asthma attack");
    expect(run("asthma", { vitals: { spo2: 89 } }).label).toBe("Life-threatening asthma attack");
  });
  test("peptic ulcer: bleeding or perforation", () => {
    expect(run("peptic_ulcer").level).toBe("mild");
    expect(run("peptic_ulcer", { symptoms: ["gi_bleeding"] }).tone).toBe("danger");
  });
  test("migraine: red flags for a secondary headache", () => {
    expect(run("migraine", { age: 30 }).level).toBe("mild");
    expect(run("migraine", { symptoms: ["stiff_neck", "fever"] }).label).toBe("Red flags: may not be migraine");
  });
  test("influenza: complications and high risk", () => {
    expect(run("influenza", { age: 30 }).level).toBe("mild");
    expect(run("influenza", { age: 70 }).label).toBe("Influenza in a high-risk patient");
    expect(run("influenza", { vitals: { spo2: 91 } }).label).toBe("Complicated influenza");
  });
  test("allergy: anaphylaxis", () => {
    expect(run("allergy").label).toBe("Allergic rhinitis");
    expect(run("allergy", { symptoms: ["facial_swelling", "breathlessness"] }).label).toBe("Possible anaphylaxis");
  });
  test("diseases without a severity scale give none (they still show red flags from the knowledge base)", () => {
    for (const d of ["chickenpox", "gerd", "bronchitis", "pharyngitis", "sinusitis"]) expect(run(d)).toBeNull();
  });
  test("an unknown disease or an unknown danger sign is ignored", () => {
    expect(run("leprosy")).toBeNull();
    expect(run("dengue", { dangerSigns: ["made_up"] }).level).toBe("mild");
  });
});

test("the form offers exactly the danger signs the backend accepts", () => {
  const file = path.join(__dirname, "..", "..", "frontend", "src", "pages", "doctor", "clinicalSupport", "components", "dangerSigns.js");
  if (!fs.existsSync(file)) return; // the backend image does not contain the frontend
  const ids = [...fs.readFileSync(file, "utf8").matchAll(/id: "([a-z_]+)"/g)].map((m) => m[1]);
  expect(ids).toEqual(DANGER_SIGN_IDS);
});
