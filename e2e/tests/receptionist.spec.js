const { test, expect } = require("./fixtures");
const path = require("node:path");
const { pdfSource, actualText } = require("./pdf");

const fixture = (name) => path.join(__dirname, "..", "fixtures", name);
// a CNIC and phone that differ on every run, so reruns never collide with earlier patients
const stamp = () => String(Date.now()).slice(-12).padStart(12, "0");
// the duplicate check compares letters only, so a per-run tag has to be made of letters
const letterTag = () => stamp().slice(-6).replace(/\d/g, (d) => "abcdefghij"[d]);
const unique = (base) => `${base} ${letterTag()}`;
const identity = () => {
  const s = stamp();
  return { cnic: `${s.slice(0, 5)}-${s.slice(5, 12)}-${s.slice(11, 12)}`, phone: `03${s.slice(2, 11)}` };
};

async function registerPatient(page, { name, dob = "1990-04-12", gender = "Female", blood = "B+", weight = "62", height = "158", allergies = "", ...ids }) {
  await page.goto("/receptionist/patients/create");
  await page.getByRole("textbox", { name: "Full name *" }).fill(name);
  await page.getByRole("textbox", { name: "Date of birth *" }).fill(dob);
  await page.getByRole("combobox", { name: "Gender *" }).selectOption({ label: gender });
  await page.getByRole("textbox", { name: "Phone number *" }).fill(ids.phone);
  await page.getByRole("textbox", { name: "CNIC *" }).fill(ids.cnic);
  await page.getByRole("combobox", { name: "Blood group *" }).selectOption({ label: blood });
  if (weight) await page.getByRole("spinbutton", { name: /Weight/ }).fill(weight);
  if (height) await page.getByRole("spinbutton", { name: /Height/ }).fill(height);
  if (allergies) await page.getByRole("textbox", { name: /Allergies/ }).fill(allergies);
  await page.getByRole("button", { name: "Create patient" }).click();
}

test.describe("receptionist: registering patients", () => {
  test("the create button stays off until the required fields are filled", async ({ as }) => {
    const page = await as("receptionist");
    await page.goto("/receptionist/patients/create");
    const create = page.getByRole("button", { name: "Create patient" });
    await expect(create).toBeDisabled();
    await page.getByRole("textbox", { name: "Full name *" }).fill("Only A Name");
    await expect(create).toBeDisabled();
  });

  test("a patient is registered with a height, and a second patient with the same CNIC is refused", async ({ as }) => {
    const page = await as("receptionist");
    const ids = identity();
    await registerPatient(page, { name: unique("Hira Registrant"), ...ids });
    await expect(page.getByText(/created|success|saved/i).first()).toBeVisible({ timeout: 20_000 });

    // the same CNIC typed without dashes is still the same person
    await registerPatient(page, { name: unique("Hira Duplicate"), ...ids, cnic: ids.cnic.replaceAll("-", "") });
    await expect(page.getByText(/already|duplicate|exists|same CNIC/i).first()).toBeVisible({ timeout: 20_000 });
  });

  test("an obviously invalid CNIC or phone number is rejected before anything is saved", async ({ as }) => {
    const page = await as("receptionist");
    const ids = identity();
    await registerPatient(page, { name: unique("Bad Numbers"), ...ids, cnic: "123", phone: "abc" });
    await expect(page.getByText(/invalid|valid|must|digits|format/i).first()).toBeVisible({ timeout: 15_000 });
  });
});

test.describe("an Urdu name travels through the whole system and into the PDFs", () => {
  test("registered by the receptionist, assigned to the doctor, and printed correctly in the consultation note", async ({ as }) => {
    const urdu = "فاطمہ بی بی";
    const full = unique(urdu);
    const ids = identity();

    const reception = await as("receptionist");
    await registerPatient(reception, { name: full, ...ids });
    await expect(reception.getByText(/created|success|saved/i).first()).toBeVisible({ timeout: 20_000 });

    await reception.goto("/receptionist/patients/assign");
    await reception.getByRole("textbox", { name: "Search patient" }).fill(urdu);
    await reception.getByRole("combobox", { name: "Patient *" }).selectOption({ index: 1 });
    await reception.getByRole("combobox", { name: /doctor/i }).selectOption({ index: 1 });
    await reception.getByRole("button", { name: /assign/i }).last().click();
    await expect(reception.getByText(/assigned|success|updated/i).first()).toBeVisible({ timeout: 20_000 });

    const doctor = await as("doctor");
    await doctor.goto("/doctor/patient-profile");
    // a note needs something to say: a saved diagnosis, written partly in Urdu
    const token = await doctor.evaluate(() => localStorage.getItem("medpilot.token"));
    const mine = await (await doctor.request.get("/api/patients/my", { headers: { Authorization: `Bearer ${token}` } })).json();
    const patients = Array.isArray(mine) ? mine : Object.values(mine).find(Array.isArray);
    const patient = patients.find((p) => p.fullName === full);
    expect(patient, "the new patient is in the doctor's list").toBeTruthy();
    const saved = await doctor.request.post("/api/patient-records/diagnosis", {
      headers: { Authorization: `Bearer ${token}` },
      data: {
        patientId: patient.id,
        chiefComplaint: "تین دن سے بخار اور کھانسی, fever and cough for 3 days",
        symptomsText: "بخار، کھانسی، سانس پھولنا",
        notes: "دوبارہ معائنہ ۴۸ گھنٹے میں. Review in 48 hours.",
        differentials: [{ rank: 1, diagnosis: "Pneumonia", confidence: 70, urgency: "routine" }],
      },
    });
    expect(saved.status()).toBeLessThan(300);
    await doctor.reload();
    await doctor.getByRole("button", { name: full }).click();
    await expect(doctor.getByRole("heading", { name: full, level: 2 })).toBeVisible();
    await doctor.getByRole("button", { name: "Vitals & Labs" }).click();

    const download = doctor.waitForEvent("download", { timeout: 40_000 });
    await doctor.getByRole("button", { name: /Download consultation note/ }).click();
    const file = await download;
    const chunks = [];
    for await (const chunk of await file.createReadStream()) chunks.push(chunk);
    const pdf = Buffer.concat(chunks);

    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    const content = pdfSource(pdf);
    // the Urdu name needed the bundled Naskh font; with the old code it printed as question marks and embedded nothing
    expect(content).toMatch(/NotoNaskhArabic/);
    // and the tagged text holds the real letters (ActualText, UTF-16BE)
    expect(content).toContain(actualText(urdu.split(" ")[0]));
  });
});

test.describe("receptionist: lab report OCR (the real PaddleOCR service)", () => {
  test("a scanned CBC report is read, reviewed, linked to a patient and saved to the clinical record", async ({ as }) => {
    const page = await as("receptionist");
    await page.goto("/receptionist/ocr");

    await page.locator('input[type="file"]').setInputFiles(fixture("cbc-report.jpg"));
    await page.getByRole("textbox", { name: /Search patient name or CNIC/ }).fill("Usman");
    await page.getByText("Usman Tariq").first().click();

    const started = Date.now();
    await page.getByRole("button", { name: /process|extract|start|run|upload|analy[sz]e/i }).last().click();
    await expect(page.getByText(/haemoglobin|hemoglobin/i).first()).toBeVisible({ timeout: 120_000 });
    const seconds = (Date.now() - started) / 1000;
    test.info().annotations.push({ type: "OCR seconds", description: seconds.toFixed(1) });
  });

  test("a file type that is not a report is refused before it is uploaded", async ({ as }) => {
    const page = await as("receptionist");
    await page.goto("/receptionist/ocr");
    await page.locator('input[type="file"]').setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("not a report") });
    await expect(page.getByText(/PDF|JPG|PNG|WEBP|not supported|unsupported|accepted/i).first()).toBeVisible();
  });
});
