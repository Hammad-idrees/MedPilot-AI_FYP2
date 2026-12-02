const { GUIDELINES, REVIEW_STATUS, getGuideline } = require("../data/treatmentGuidelines");
const { findGuidelines, regimenStatus } = require("../utils/treatmentPlan");
const { runSafetyCheck } = require("../utils/medicationSafety");

const best = (text) => findGuidelines(text)[0]?.guideline.id ?? null;

describe("data set integrity", () => {
  test("is marked as not clinically reviewed", () => {
    expect(REVIEW_STATUS.reviewed).toBe(false);
    expect(REVIEW_STATUS.message).toMatch(/not been clinically reviewed/);
  });

  test("ids are unique and lookups work", () => {
    const ids = GUIDELINES.map((g) => g.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(getGuideline("hypertension").name).toBe("Hypertension");
    expect(getGuideline("nope")).toBeNull();
  });

  test.each(GUIDELINES.map((g) => [g.id, g]))("%s is complete and cites its sources", (id, g) => {
    expect(g.name && g.category && g.summary).toBeTruthy();
    expect(g.aliases.length).toBeGreaterThan(0);
    expect(g.regimens.length).toBeGreaterThan(0);
    expect(g.monitoring.length).toBeGreaterThan(0);
    expect(g.redFlags.length).toBeGreaterThan(0);
    expect(g.nonDrug.length).toBeGreaterThan(0);
    expect(g.followUp.interval).toBeTruthy();
    expect(g.sources.length).toBeGreaterThan(0);
    for (const s of g.sources) {
      expect(s.name).toBeTruthy();
      expect(s.year).toBeGreaterThanOrEqual(2000);
    }
  });

  test("related calculators exist", () => {
    const { describeCalculators } = require("../utils/calculators");
    const known = describeCalculators().map((c) => c.id);
    for (const g of GUIDELINES) for (const calc of g.relatedCalculators) expect(known).toContain(calc);
  });

  test("every regimen names a line and its drugs have a parseable dose and frequency", () => {
    for (const g of GUIDELINES) {
      const regimenIds = g.regimens.map((r) => r.id);
      expect(new Set(regimenIds).size).toBe(regimenIds.length);
      for (const r of g.regimens) {
        expect(["first", "alternative", "add-on"]).toContain(r.line);
        expect(r.when).toBeTruthy();
        expect(r.drugs.length).toBeGreaterThan(0);
        for (const d of r.drugs) {
          expect(d.drugName).toBeTruthy();
          expect(d.dose).toMatch(/^\d/);
          expect(d.frequency).toBeTruthy();
        }
      }
    }
  });
});

describe("the curated regimens agree with the safety knowledge base", () => {
  // A regimen written for an adult with normal kidneys, no allergies and no other drugs must not trip
  // the safety check. If it does, either the guideline or the drug database is wrong.
  const clean = { prescription: null, existingMeds: [], patient: { allergies: "", chronicDiseases: "" }, renal: { crcl: 100 } };

  test.each(GUIDELINES.flatMap((g) => g.regimens.map((r) => [`${g.id} / ${r.id}`, r])))("%s raises no flag for a clean adult", (label, regimen) => {
    const result = runSafetyCheck({ ...clean, prescription: regimen.drugs });
    expect(result.flags.map((f) => `${f.severity}:${f.id}`)).toEqual([]);
  });

  test("the whole course is in the structured fields: azithromycin is a 3-day course, not one dose", () => {
    const cap = GUIDELINES.find((g) => g.id === "community-acquired-pneumonia").regimens.find((r) => r.id === "cap-comorbid");
    expect(cap.drugs.find((d) => d.drugName === "Azithromycin")).toMatchObject({ dose: "500 mg", frequency: "Once daily", duration: "3 days" });
  });

  test("the corrected regimens exist: dual bronchodilator, benzathine penicillin, and allergy-specific pharyngitis options", () => {
    const ids = (guidelineId) => GUIDELINES.find((g) => g.id === guidelineId).regimens.map((r) => r.id);
    expect(ids("copd")).toContain("copd-laba-lama");
    expect(ids("streptococcal-pharyngitis")).toEqual(expect.arrayContaining(["strep-benzathine", "strep-allergy-mild", "strep-allergy-severe"]));
  });

  test("the same regimens do raise flags where they should", () => {
    const amoxicillin = GUIDELINES.find((g) => g.id === "community-acquired-pneumonia").regimens[0].drugs;
    const allergic = runSafetyCheck({ ...clean, prescription: amoxicillin, patient: { allergies: "penicillin", chronicDiseases: "" } });
    expect(allergic.flags.some((f) => f.severity === "critical")).toBe(true);

    const metformin = GUIDELINES.find((g) => g.id === "type2-diabetes").regimens[0].drugs;
    const kidney = runSafetyCheck({ ...clean, prescription: metformin, renal: { crcl: 20 } });
    expect(kidney.flags.length).toBeGreaterThan(0);

    const ppi = GUIDELINES.find((g) => g.id === "gerd").regimens[0].drugs;
    const onClopidogrel = runSafetyCheck({ ...clean, prescription: ppi, existingMeds: [{ drugName: "Clopidogrel", dose: "", frequency: "" }] });
    expect(onClopidogrel.flags.some((f) => /omeprazole/i.test(f.message))).toBe(true);
  });
});

describe("matching a diagnosis to a guideline", () => {
  test.each([
    ["Type 2 diabetes mellitus", "type2-diabetes"],
    ["T2DM", "type2-diabetes"],
    ["diabetes mellitus", "type2-diabetes"],
    ["Essential hypertension", "hypertension"],
    ["High blood pressure", "hypertension"],
    ["Community-acquired pneumonia (CAP)", "community-acquired-pneumonia"],
    ["Right lower lobe pneumonia", "community-acquired-pneumonia"],
    ["Bronchial asthma", "asthma"],
    ["COPD", "copd"],
    ["Chronic obstructive pulmonary disease", "copd"],
    ["Acute cystitis", "uncomplicated-cystitis"],
    ["Urinary tract infection", "uncomplicated-cystitis"],
    ["Bacterial tonsillitis", "streptococcal-pharyngitis"],
    ["Group A streptococcal pharyngitis", "streptococcal-pharyngitis"],
    ["Strep throat", "streptococcal-pharyngitis"],
    ["Acute gastroenteritis", "acute-gastroenteritis"],
    ["GERD", "gerd"],
    ["Hypercholesterolaemia", "dyslipidaemia"],
    ["Dengue fever", "dengue-fever"],
    ["Typhoid fever", "enteric-fever"],
    ["Enteric fever (XDR typhoid suspected)", "enteric-fever"],
    ["H. pylori infection", "h-pylori-peptic-ulcer"],
    ["Duodenal ulcer", "h-pylori-peptic-ulcer"],
    ["Congestive heart failure", "heart-failure"],
    ["HFrEF", "heart-failure"],
    ["Atrial fibrillation", "atrial-fibrillation"],
    ["Stable angina", "chronic-coronary-syndrome"],
    ["Ischaemic heart disease", "chronic-coronary-syndrome"],
    ["Primary hypothyroidism", "hypothyroidism"],
    ["Acute gout flare", "gout"],
    ["Cellulitis of the left leg", "cellulitis"],
    ["Amoebic dysentery", "intestinal-amoebiasis-giardiasis"],
    ["Giardiasis", "intestinal-amoebiasis-giardiasis"],
    ["Vaginal thrush", "vulvovaginal-candidiasis"],
    ["Knee osteoarthritis", "osteoarthritis"],
    // added with the statistical diagnosis model
    ["Malaria", "uncomplicated-malaria"],
    ["Plasmodium vivax malaria", "uncomplicated-malaria"],
    ["Pulmonary tuberculosis", "pulmonary-tuberculosis"],
    ["Sputum positive TB", "pulmonary-tuberculosis"],
    ["Acute viral hepatitis", "acute-viral-hepatitis"],
    ["Hepatitis E", "acute-viral-hepatitis"],
    ["Hepatitis A infection", "acute-viral-hepatitis"],
    ["Common cold", "common-cold"],
    ["Viral upper respiratory tract infection", "common-cold"],
    ["URTI", "common-cold"],
  ])("%s -> %s", (text, id) => {
    expect(best(text)).toBe(id);
  });

  test("near-misses are excluded rather than guessed", () => {
    for (const text of [
      "Diabetes insipidus",
      "Gestational diabetes",
      "Type 1 diabetes",
      "Diabetic ketoacidosis",
      "Pulmonary hypertension",
      "Portal hypertension",
      "Hospital-acquired pneumonia",
      "Aspiration pneumonia",
      "Viral pneumonia",
      "Pyelonephritis",
      "Complicated urinary tract infection",
      "Acute severe asthma exacerbation",
      "Bloody diarrhoea",
      "Viral pharyngitis",
      "Hypertensive emergency",
      "Hypertension in pregnancy",
      // added after the clinical review
      "IDDM",
      "Insulin-dependent diabetes mellitus",
      "Juvenile diabetes",
      "Diabetes mellitus with hypoglycaemia",
      "Hyperosmolar hyperglycaemic state",
      "Malignant hypertension",
      "Accelerated hypertension",
      "Renovascular hypertension",
      "Resistant hypertension",
      "Upper urinary tract infection",
      "Febrile UTI",
      "Urosepsis",
      "Acute asthma",
      "Wheezing",
      "Hypertriglyceridaemia",
      "Familial hypercholesterolaemia",
      "Homozygous familial hypercholesterolaemia",
      "Elevated blood pressure",
      "Chest infection",
      "Lower respiratory tract infection",
      "Sore throat",
      "Pharyngitis",
      "Acute tonsillitis",
      "Dyspepsia",
      // added with the Pakistan-focused guidelines: emergencies and different diseases must not match
      "Severe dengue",
      "Dengue shock syndrome",
      "Typhoid intestinal perforation",
      "Acute decompensated heart failure",
      "Heart failure with preserved ejection fraction",
      "Acute coronary syndrome",
      "Unstable angina",
      "NSTEMI",
      "Subclinical hypothyroidism",
      "Pseudogout",
      "Necrotising fasciitis",
      "Orbital cellulitis",
      "Amoebic liver abscess",
      "Recurrent vaginal candidiasis",
      "Rheumatoid arthritis",
      "Bleeding peptic ulcer",
      "Atrial fibrillation with mitral stenosis",
      // added with the statistical diagnosis model: severe, resistant, chronic or different diseases must not match
      "Severe malaria",
      "Cerebral malaria",
      "Malaria prophylaxis",
      "MDR-TB",
      "Rifampicin-resistant tuberculosis",
      "Latent TB infection",
      "TB meningitis",
      "Spinal tuberculosis",
      "Hepatitis B",
      "Chronic hepatitis C",
      "Alcoholic hepatitis",
      "Autoimmune hepatitis",
      "Hepatitis E in pregnancy",
      "Acute liver failure",
      "Influenza",
      "Acute bacterial sinusitis",
      "Cold abscess",
      "Cold sore",
      "Allergic rhinitis",
    ]) {
      expect([text, best(text)]).toEqual([text, null]);
    }
  });

  test("a negated or ruled-out mention does not count", () => {
    for (const text of ["No hypertension", "Denies hypertension", "Hypertension excluded", "r/o pneumonia", "R/O pneumonia", "Pneumonia ruled out", "Pneumonia unlikely", "Without asthma", "No history of diabetes mellitus"]) {
      expect([text, best(text)]).toEqual([text, null]);
    }
    // the same word elsewhere in the clause still counts
    expect(best("Hypertension, no surgeries")).toBe("hypertension");
    expect(best("No fever, pneumonia")).toBe("community-acquired-pneumonia");
  });

  test("matches whole words only", () => {
    expect(best("capsule endoscopy")).toBeNull();
    expect(best("recap of history")).toBeNull();
    expect(best("hypertensive retinopathy")).toBeNull();
  });

  test("is case and punctuation insensitive, and tolerates junk", () => {
    expect(best("  TYPE-2   DIABETES, MELLITUS!! ")).toBe("type2-diabetes");
    expect(findGuidelines("")).toEqual([]);
    expect(findGuidelines(null)).toEqual([]);
    expect(findGuidelines(undefined)).toEqual([]);
    expect(findGuidelines("xyzzy")).toEqual([]);
  });

  test("the longest matching alias wins when several guidelines match", () => {
    const hits = findGuidelines("Hypertension and type 2 diabetes mellitus");
    expect(hits.map((h) => h.guideline.id)).toEqual(["type2-diabetes", "hypertension"]);
    expect(hits[0].matchedAlias).toBe("diabetes mellitus"); // 17 characters, longer than "type 2 diabetes"
    expect(hits[1].matchedAlias).toBe("hypertension");
  });
});

describe("who a guideline is written for", () => {
  const { checkApplicability, mightBePregnant } = require("../utils/treatmentPlan");
  const guideline = (id) => getGuideline(id);
  const adultWoman = { age: 34, sex: "FEMALE", isPregnant: false };

  test("every guideline is for adults only", () => {
    for (const g of GUIDELINES) expect([g.id, g.appliesTo?.minAge]).toEqual([g.id, 18]);
  });

  test("a child is refused the adult plan, with the age and a pointer to paediatric care", () => {
    const refusal = checkApplicability(guideline("community-acquired-pneumonia"), { ...adultWoman, age: 9 });
    expect(refusal.code).toBe("UNDER_AGE");
    expect(refusal.message).toMatch(/adults \(18 and over\).*patient is 9.*paediatric/);
    expect(checkApplicability(guideline("community-acquired-pneumonia"), { ...adultWoman, age: 18 })).toBeNull();
    expect(checkApplicability(guideline("asthma"), { ...adultWoman, age: 17 }).code).toBe("UNDER_AGE");
  });

  test("the cystitis guideline is for non-pregnant women only", () => {
    const cystitis = guideline("uncomplicated-cystitis");
    expect(checkApplicability(cystitis, adultWoman)).toBeNull();
    expect(checkApplicability(cystitis, { ...adultWoman, sex: "MALE" }).code).toBe("SEX");
    expect(checkApplicability(cystitis, { ...adultWoman, isPregnant: true }).code).toBe("PREGNANT");
  });

  test("pregnancy withholds the guidelines whose drugs are unsafe in it", () => {
    for (const id of ["type2-diabetes", "hypertension", "dyslipidaemia"]) {
      expect([id, checkApplicability(guideline(id), { ...adultWoman, isPregnant: true })?.code]).toEqual([id, "PREGNANT"]);
    }
    expect(checkApplicability(guideline("hypertension"), { ...adultWoman, isPregnant: false })).toBeNull();
    expect(checkApplicability(guideline("hypertension"), { ...adultWoman, isPregnant: undefined })).toBeNull();
  });

  test("an unknown age does not by itself withhold anything", () => {
    expect(checkApplicability(guideline("asthma"), { age: NaN, sex: "MALE" })).toBeNull();
  });

  test("pregnancy is worth asking about for women of child-bearing age only", () => {
    expect(mightBePregnant({ age: 30, sex: "FEMALE" })).toBe(true);
    expect(mightBePregnant({ age: 12, sex: "FEMALE" })).toBe(true);
    expect(mightBePregnant({ age: 50, sex: "FEMALE" })).toBe(true);
    expect(mightBePregnant({ age: 51, sex: "FEMALE" })).toBe(false);
    expect(mightBePregnant({ age: 30, sex: "MALE" })).toBe(false);
  });
});

describe("regimen status from safety flags", () => {
  test("blocked beats caution beats clear", () => {
    expect(regimenStatus([])).toBe("clear");
    expect(regimenStatus([{ severity: "info" }])).toBe("clear");
    expect(regimenStatus([{ severity: "warning" }])).toBe("caution");
    expect(regimenStatus([{ severity: "warning" }, { severity: "critical" }])).toBe("blocked");
  });

  test("nothing flagged but something unchecked is 'unchecked', and a flag still outranks it", () => {
    expect(regimenStatus([], { safe: false })).toBe("unchecked");
    expect(regimenStatus([{ severity: "info" }], { safe: false })).toBe("unchecked");
    expect(regimenStatus([], { safe: true })).toBe("clear");
    expect(regimenStatus([{ severity: "warning" }], { safe: false })).toBe("caution");
    expect(regimenStatus([{ severity: "critical" }], { safe: false })).toBe("blocked");
  });
});
