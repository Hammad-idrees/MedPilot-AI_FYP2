const { test, expect } = require("./fixtures");

async function startPrescription(page, patientName, drug, dose) {
  await page.goto("/doctor/medication-safety");
  // the option reads "Name — ID #n" and the id changes whenever the demo data is reseeded
  const patients = page.getByRole("combobox", { name: "Patient" });
  await expect(patients.locator("option", { hasText: patientName })).toHaveCount(1);
  const label = (await patients.locator("option").allInnerTexts()).find((text) => text.startsWith(patientName));
  await patients.selectOption({ label });
  await page.getByPlaceholder("Type drug name or disease…").fill(drug);
  await page.getByPlaceholder("e.g. 500mg").fill(dose);
  await page.getByRole("button", { name: "Add to Prescription" }).click();
}

const tokenOf = (page) => page.evaluate(() => localStorage.getItem("medpilot.token"));

test.describe("medication safety", () => {
  test("a drug the patient is allergic to is a critical flag, and nothing proceeds until a reason is written", async ({ as }) => {
    const page = await as("doctor");
    await startPrescription(page, "Mariam Aslam", "Amoxicillin", "500mg");
    await page.getByRole("button", { name: "Run Safety Check" }).click();

    await expect(page.getByText("1 Critical Flag — Review Required")).toBeVisible();
    await expect(page.getByText(/known allergy to penicillin - amoxicillin belongs to the same class/)).toBeVisible();
    const proceed = page.getByRole("button", { name: "Acknowledge all critical flags to continue" });
    await expect(proceed).toBeDisabled();

    await page.getByRole("button", { name: "Override" }).click();
    const reason = page.getByRole("textbox", { name: /State clinical reason/ });
    const confirm = page.getByRole("button", { name: "Confirm" });
    await expect(confirm).toBeDisabled();
    await reason.fill("abc");
    await expect(confirm).toBeDisabled(); // under five characters
    await reason.fill("Tolerated amoxicillin before, allergy label doubtful");
    await expect(confirm).toBeEnabled();
    await confirm.click();

    await expect(page.getByText("Acknowledged", { exact: true })).toBeVisible();
    await expect(page.getByText(/Reason: Tolerated amoxicillin before/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Continue to Dosage Review" })).toBeEnabled();
  });

  test("a drug the rules could not fully check cannot be saved until the prescriber ticks that they checked it elsewhere", async ({ as }) => {
    const page = await as("doctor");
    await startPrescription(page, "Usman Tariq", "Methotrexate", "10mg");
    await page.getByRole("button", { name: "Run Safety Check" }).click();
    await expect(page.getByTestId("dose-unchecked")).toContainText("Methotrexate");
    await page.getByRole("button", { name: "Continue to Dosage Review" }).click();
    await page.getByRole("button", { name: "Generate Prescription" }).click();

    await page.getByRole("checkbox", { name: /I, Dr\. Sara Ahmed, confirm/ }).check();
    await page.getByRole("checkbox", { name: /complies with local drug formulary/ }).check();
    const save = page.getByRole("button", { name: "Save to Patient Record" });
    // approved, but the unchecked drug has not been acknowledged
    await expect(page.getByTestId("unchecked-acknowledgement")).toContainText("Methotrexate");
    await expect(save).toBeDisabled();

    await page.getByRole("checkbox", { name: /I have checked these in another reference/ }).check();
    await expect(save).toBeEnabled();
    await save.click();
    await expect(page.getByText(/saved/i).first()).toBeVisible({ timeout: 20_000 });
  });

  test("the server refuses to save a prescription with an unchecked drug unless it is acknowledged, whatever the browser sends", async ({ as }) => {
    const page = await as("doctor");
    await page.goto("/doctor/medication-safety");
    const token = await tokenOf(page);
    const headers = { Authorization: `Bearer ${token}` };
    const mine = await (await page.request.get("/api/patients/my", { headers })).json();
    const list = Array.isArray(mine) ? mine : Object.values(mine).find(Array.isArray);
    const usman = list.find((p) => p.fullName === "Usman Tariq");
    const drug = { drugName: "Methotrexate", dose: "10mg", route: "Oral", frequency: "Once weekly", duration: "4 weeks" };

    const refused = await page.request.post("/api/patient-records/prescription", { headers, data: { patientId: usman.id, drugs: [drug] } });
    expect(refused.status()).toBe(409);
    expect((await refused.json()).code).toBe("UNACKNOWLEDGED_UNCHECKED");

    const notABoolean = await page.request.post("/api/patient-records/prescription", { headers, data: { patientId: usman.id, drugs: [drug], uncheckedAcknowledged: "yes" } });
    expect(notABoolean.status()).toBe(400);
  });

  test("the whole path: override, dosage review, approval, a saved prescription and a downloadable PDF", async ({ as }) => {
    const page = await as("doctor");
    await startPrescription(page, "Mariam Aslam", "Amoxicillin", "500mg");
    await page.getByRole("button", { name: "Run Safety Check" }).click();
    await page.getByRole("button", { name: "Override" }).click();
    await page.getByRole("textbox", { name: /State clinical reason/ }).fill("Tolerated amoxicillin before, allergy label doubtful");
    await page.getByRole("button", { name: "Confirm" }).click();
    await page.getByRole("button", { name: "Continue to Dosage Review" }).click();

    await expect(page.getByText("Recommended Range", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Generate Prescription" }).click();

    await expect(page.getByText("Medical Prescription")).toBeVisible();
    await expect(page.getByRole("row", { name: /Amoxicillin 500mg Oral Once daily 7 days/ })).toBeVisible();
    const save = page.getByRole("button", { name: "Save to Patient Record" });
    await expect(save).toBeDisabled(); // not before the doctor confirms
    await page.getByRole("checkbox", { name: /I, Dr\. Sara Ahmed, confirm/ }).check();
    await page.getByRole("checkbox", { name: /complies with local drug formulary/ }).check();
    await expect(save).toBeEnabled();
    await save.click();
    await expect(page.getByText(/saved/i).first()).toBeVisible({ timeout: 20_000 });

    const download = page.waitForEvent("download", { timeout: 30_000 });
    await page.getByRole("button", { name: "Export PDF" }).click();
    const file = await download;
    const stream = await file.createReadStream();
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    const bytes = Buffer.concat(chunks);
    expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
    expect(bytes.length).toBeGreaterThan(1500);
  });

  test("warfarin together with an anti-inflammatory is flagged as a drug interaction", async ({ as }) => {
    const page = await as("doctor");
    await startPrescription(page, "Bilal Ahmed", "Ibuprofen", "400mg");
    await page.getByRole("button", { name: "Run Safety Check" }).click();
    const interactions = page.getByRole("heading", { name: /Drug–Drug Interactions/ });
    await expect(interactions).toBeVisible();
    await expect(page.getByText(/warfarin/i).first()).toBeVisible();
    await expect(page.getByText(/0 flags/).first()).toBeVisible(); // another section is clean
    await expect(page.getByText("No drug–drug interactions detected")).toHaveCount(0);
  });

  test("a drug the rules know only partly (methotrexate has no dose range) is not called safe either, and its dose is named as unchecked", async ({ as }) => {
    const page = await as("doctor");
    await startPrescription(page, "Usman Tariq", "Methotrexate", "10mg");
    await page.getByRole("button", { name: "Run Safety Check" }).click();
    await expect(page.getByTestId("dose-unchecked")).toContainText("Methotrexate");
    await expect(page.getByText("No Safety Issues Found")).toHaveCount(0);
    await expect(page.getByText(/appears safe/)).toHaveCount(0);
  });

  test("a drug the knowledge base does not know raises no flag, and the page does not call that safe", async ({ as }) => {
    const page = await as("doctor");
    await startPrescription(page, "Usman Tariq", "Zzzfakedrugol", "10mg");
    await page.getByRole("button", { name: "Run Safety Check" }).click();
    await expect(page.getByRole("heading", { name: /Drug–Drug Interactions/ })).toBeVisible();
    // no flags, but also no green all-clear: the drug was never looked at
    await expect(page.getByText("Not Fully Checked")).toBeVisible();
    await expect(page.getByTestId("unrecognised-drugs")).toContainText("zzzfakedrugol");
    await expect(page.getByText("No Safety Issues Found")).toHaveCount(0);
    await expect(page.getByText(/appears safe/)).toHaveCount(0);
  });

  test("for a drug the rules do not know, the doctor can fetch its real FDA label (openFDA), and a made-up drug gets 'no label', not 'safe'", async ({ as, request }) => {
    const reachable = await request.get("https://api.fda.gov/drug/label.json?limit=1", { timeout: 8000 }).then((r) => r.ok(), () => false);
    test.skip(!reachable, "openFDA is not reachable from this machine");

    const page = await as("doctor");
    const sent = [];
    page.on("request", (r) => {
      if (r.url().includes("/medication-safety/label")) sent.push(r.url());
    });

    await startPrescription(page, "Usman Tariq", "Ivermectin", "12mg");
    await page.getByRole("button", { name: "Run Safety Check" }).click();
    await expect(page.getByText("Not Fully Checked")).toBeVisible();
    expect(sent).toHaveLength(0); // nothing is fetched until the doctor asks

    await page.getByRole("button", { name: "Look up the FDA label for ivermectin" }).click();
    const lookup = page.getByTestId("label-lookup-ivermectin");
    await expect(lookup).toContainText(/FDA label for/i, { timeout: 30_000 });
    await expect(lookup).toContainText(/ivermectin/i);
    await expect(lookup.getByRole("link", { name: /DailyMed/ })).toHaveAttribute("href", /^https:\/\/dailymed\.nlm\.nih\.gov\//);
    await expect(lookup).toContainText(/not a safety check/);
    // it is reference text: the page still says the drug was not checked and offers no green light
    await expect(page.getByText("No Safety Issues Found")).toHaveCount(0);

    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain("drug=ivermectin");
    expect(sent[0]).not.toMatch(/Usman|Tariq|patient/i);
  });

  test("the lookup for a made-up drug says no label was found and that this is not safety", async ({ as, request }) => {
    const reachable = await request.get("https://api.fda.gov/drug/label.json?limit=1", { timeout: 8000 }).then((r) => r.ok(), () => false);
    test.skip(!reachable, "openFDA is not reachable from this machine");

    const page = await as("doctor");
    await startPrescription(page, "Usman Tariq", "Zzzfakedrugol", "10mg");
    await page.getByRole("button", { name: "Run Safety Check" }).click();
    await page.getByRole("button", { name: "Look up the FDA label for zzzfakedrugol" }).click();
    await expect(page.getByTestId("label-lookup-zzzfakedrugol")).toContainText(/No FDA label was found.*not a finding of safety/, { timeout: 30_000 });
  });

  test("the server refuses to save a prescription with an unacknowledged critical flag, whatever the browser does", async ({ as }) => {
    const page = await as("doctor");
    await page.goto("/doctor/medication-safety");
    const token = await tokenOf(page);
    expect(token).toBeTruthy();
    const headers = { Authorization: `Bearer ${token}` };

    const mine = await page.request.get("/api/patients/my", { headers });
    const patients = (await mine.json()).patients ?? (await mine.json());
    const list = Array.isArray(patients) ? patients : Object.values(patients).find(Array.isArray);
    const mariam = list.find((p) => p.fullName === "Mariam Aslam");
    expect(mariam, "Mariam Aslam is in the demo data").toBeTruthy();

    const drug = { drugName: "Amoxicillin", dose: "500mg", route: "Oral", frequency: "Once daily", duration: "7 days" };
    // no acknowledgement at all: refused as a conflict, naming the flags
    const refused = await page.request.post("/api/patient-records/prescription", { headers, data: { patientId: mariam.id, drugs: [drug] } });
    expect(refused.status()).toBe(409);
    const body = await refused.json();
    expect(body.code ?? body.data?.code).toBe("UNACKNOWLEDGED_CRITICAL");
    const flags = body.flags ?? body.data?.flags ?? [];
    expect(flags.length).toBeGreaterThan(0);

    // a reason that is too short does not count as an acknowledgement
    const tooShort = await page.request.post("/api/patient-records/prescription", {
      headers,
      data: { patientId: mariam.id, drugs: [drug], overrides: Object.fromEntries(flags.map((flag) => [flag.id, "x"])) },
    });
    expect(tooShort.status()).toBe(409);
  });
});
