const { buildConsultationNote } = require("../utils/consultationNote");
const { renderConsultationNotePdf } = require("../services/consultationNotePdfService");
const { pdfText } = require("./helpers/pdfText");

const patient = {
  id: 1,
  fullName: "Muhammad Ali Khan",
  dateOfBirth: new Date("1985-05-01"),
  gender: "MALE",
  weight: 82,
  allergies: "penicillin",
  chronicDiseases: "Hypertension",
  currentMedications: "Amlodipine 5 mg",
};
const doctor = { fullName: "Sara Ahmed", hospital: "City Hospital" };
const generatedAt = new Date("2026-10-02T09:00:00Z");

const diagnosis = (over = {}) => ({
  id: 4,
  createdAt: new Date("2026-10-01T10:00:00Z"),
  chiefComplaint: "Cough and fever for 3 days",
  symptomsText: "Productive cough, fever, mild breathlessness",
  notes: "Smoker, 10 pack-years",
  urgentFlags: JSON.stringify(["Oxygen saturation below 94%"]),
  differentials: JSON.stringify(
    ["Pneumonia", "Acute bronchitis", "COVID-19", "Influenza", "Asthma exacerbation", "Pulmonary embolism"].map((name, i) => ({
      rank: i + 1,
      diagnosis: name,
      confidence: 80 - i * 10,
      urgency: i === 0 ? "urgent" : "routine",
    })),
  ),
  ...over,
});

const prescription = (over = {}) => ({
  id: 9,
  createdAt: new Date("2026-10-01T11:00:00Z"),
  drugs: JSON.stringify([{ drugName: "Azithromycin", dose: "500 mg", route: "Oral", frequency: "Once daily", duration: "3 days" }]),
  notes: "Review in 48 hours",
  safetyReview: JSON.stringify({ summary: { total: 0, critical: 0, warning: 0, info: 0 }, flags: [] }),
  ...over,
});

const build = (over = {}) =>
  buildConsultationNote({
    patient,
    doctor,
    vitals: { recordedAt: new Date("2026-10-01T09:30:00Z"), systolicBp: 128, diastolicBp: 82, heartRate: 96, temperatureC: 38.4, spo2: 93 },
    diagnosis: diagnosis(),
    visit: { visitDate: new Date("2026-10-01T10:30:00Z"), summary: "Chest clear on the right, crackles left base", plan: "Chest X-ray, start antibiotics" },
    prescription: prescription(),
    abnormalLabs: [
      { testName: "CRP", value: 84, unit: "mg/L", flag: "HIGH", reportDate: new Date("2026-09-30T00:00:00Z") },
      { testName: "Haemoglobin", value: 6.5, unit: "g/dL", flag: "CRITICAL_LOW", reportDate: new Date("2026-09-28T00:00:00Z") },
    ],
    generatedAt,
    ...over,
  });

describe("buildConsultationNote", () => {
  test("assembles every section from the records", () => {
    const note = build();
    expect(note.patient).toMatchObject({ fullName: "Muhammad Ali Khan", age: 41, sex: "male", allergies: "penicillin" });
    expect(note.presenting).toMatchObject({ complaint: "Cough and fever for 3 days", notes: "Smoker, 10 pack-years" });
    expect(note.vitals).toEqual([
      ["Blood pressure", "128/82 mmHg"],
      ["Heart rate", "96 /min"],
      ["Temperature", "38.4 C"],
      ["SpO2", "93 %"],
    ]);
    expect(note.visit).toMatchObject({ summary: "Chest clear on the right, crackles left base", plan: "Chest X-ray, start antibiotics" });
    expect(note.prescription.drugs).toHaveLength(1);
    expect(note.urgentFlags).toEqual(["Oxygen saturation below 94%"]);
  });

  test("keeps the five most likely differentials in rank order and says they are AI suggestions", () => {
    const note = build();
    expect(note.differentials).toHaveLength(5);
    expect(note.differentials.map((d) => d.diagnosis)[0]).toBe("Pneumonia");
    expect(note.differentials.at(-1).diagnosis).toBe("Asthma exacerbation");
    expect(note.differentialsNote).toMatch(/AI-generated/i);
  });

  test("lists abnormal results with the critical ones first", () => {
    const note = build();
    expect(note.abnormalResults.map((r) => r.testName)).toEqual(["Haemoglobin", "CRP"]);
    expect(note.abnormalResults[0].flag).toBe("critically low");
  });

  test("leaves out sections that have no data instead of printing blanks", () => {
    const note = build({ vitals: null, visit: null, diagnosis: null, abnormalLabs: [] });
    expect(note.vitals).toEqual([]);
    expect(note.visit).toBeNull();
    expect(note.presenting).toBeNull();
    expect(note.differentials).toEqual([]);
    expect(note.abnormalResults).toEqual([]);
    expect(note.prescription).not.toBeNull();
  });

  test("corrupt stored JSON prints as empty rather than failing", () => {
    const note = build({
      diagnosis: diagnosis({ differentials: "{not json", urgentFlags: "[oops" }),
      prescription: prescription({ drugs: "nope", safetyReview: "nope" }),
    });
    expect(note.differentials).toEqual([]);
    expect(note.urgentFlags).toEqual([]);
    expect(note.prescription.drugs).toEqual([]);
    expect(note.prescription.review).toBeNull();
  });

  test("keeps a known likelihood band and drops an unknown one", () => {
    const note = build({
      diagnosis: diagnosis({
        differentials: JSON.stringify([
          { rank: 1, diagnosis: "Dengue", likelihood: "moderate" },
          { rank: 2, diagnosis: "Malaria", likelihood: "certain" },
        ]),
      }),
    });
    expect(note.differentials.map((d) => [d.diagnosis, d.likelihood, d.confidence])).toEqual([
      ["Dengue", "moderate", null],
      ["Malaria", null, null],
    ]);
  });

  test("ignores malformed differential entries and clamps confidence", () => {
    const note = build({
      diagnosis: diagnosis({
        differentials: JSON.stringify([null, 5, { diagnosis: "Anaemia", confidence: 250 }, { rank: 2 }, { diagnosis: "Gout", confidence: "x" }]),
      }),
    });
    expect(note.differentials.map((d) => [d.diagnosis, d.confidence])).toEqual([
      ["Anaemia", 100],
      ["Gout", null],
    ]);
  });
});

describe("renderConsultationNotePdf", () => {
  const render = (note) => renderConsultationNotePdf(note, { compress: false });

  test("produces a PDF containing the clinical content", async () => {
    const pdf = await render(build());
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    const text = pdfText(pdf);
    for (const expected of ["Consultation note", "Muhammad Ali Khan", "Cough and fever", "Pneumonia", "Azithromycin", "Haemoglobin", "crackles left base"]) {
      expect(text).toContain(expected);
    }
  });

  test("prints the likelihood band, or an older record's percentage", async () => {
    const differentials = JSON.stringify([
      { rank: 1, diagnosis: "Dengue", likelihood: "moderate" },
      { rank: 2, diagnosis: "Malaria", confidence: 12 },
    ]);
    const text = pdfText(await render(build({ diagnosis: diagnosis({ differentials }) })));
    expect(text).toContain("CONFIDENCE"); // table headers are printed in capitals
    expect(text).toContain("Medium");
    expect(text).toContain("12%");
  });

  test("labels the differentials as AI suggestions and carries the disclaimer", async () => {
    const text = pdfText(await render(build()));
    expect(text).toMatch(/AI-generated/);
    expect(text).toMatch(/decision-support software/);
  });

  test("a script no bundled font covers prints as ? instead of garbling the page", async () => {
    const text = pdfText(await render(build({ patient: { ...patient, fullName: "张伟 Khan" } })));
    expect(text).toContain("?? Khan");
  });

  test("Urdu names are drawn in a real font rather than replaced (see pdfFonts.test.js for what is embedded)", async () => {
    const pdf = (await render(build({ patient: { ...patient, fullName: "علی Khan" } }))).toString("latin1");
    expect(pdf).toMatch(/NotoNaskhArabic/);
    expect(pdfText(Buffer.from(pdf, "latin1"))).not.toContain("?? Khan");
  });

  test("a note with a very long field still renders within a bounded number of pages", async () => {
    const long = "word ".repeat(4000);
    const pdf = await render(build({ visit: { visitDate: generatedAt, summary: long, plan: long } }));
    const pages = (pdf.toString("latin1").match(/\/Type \/Page\b/g) || []).length;
    expect(pages).toBeGreaterThan(0);
    expect(pages).toBeLessThan(40);
  });
});
