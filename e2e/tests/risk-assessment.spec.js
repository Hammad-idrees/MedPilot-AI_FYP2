const { test, expect } = require("./fixtures");

// An assessment is throttled per patient (5 s), so each test uses its own patient and never assesses the same one twice in a row
// unless that is what it checks.
async function assess(page, name) {
  await page.goto("/doctor/predictive-analytics");
  await page.getByRole("button", { name: new RegExp(name) }).click();
  const run = page.getByRole("button", { name: "Run risk assessment" });
  await run.click();
  // another test may have assessed this patient a moment ago: wait out the throttle once
  const throttled = page.getByText(/Wait \d+ seconds? before running another assessment/);
  const done = page.getByText(/Model version|Guideline results only/);
  await expect(throttled.or(done)).toBeVisible({ timeout: 30_000 });
  if (await throttled.isVisible()) {
    await page.waitForTimeout(6_000);
    await run.click();
  }
  await expect(done).toBeVisible({ timeout: 30_000 });
}

test.describe("predictive risk analytics (the real model service)", () => {
  test("a patient with a diabetic glucose and HbA1c gets a model score, the guideline result next to it, and what drove it", async ({ as }) => {
    const page = await as("doctor");
    const started = Date.now();
    await assess(page, "Usman Tariq");
    test.info().annotations.push({ type: "risk seconds", description: ((Date.now() - started) / 1000).toFixed(1) });

    await expect(page.getByText("Type 2 diabetes").first()).toBeVisible();
    await expect(page.getByText(/Model score \d+%/)).toBeVisible();
    // the guideline result is shown with its source, so the model score is never the only evidence
    await expect(page.getByText("Diabetes range", { exact: true })).toBeVisible();
    await expect(page.getByText("ADA Standards of Care")).toBeVisible();
    // the drivers of the score
    await expect(page.getByText("raises").first()).toBeVisible();
    // what the model cannot judge is said so, not scored
    await expect(page.getByText("NOT ENOUGH DATA").first()).toBeVisible();
    await expect(page.getByText(/Needs at least \d+ of \d+ measurements/).first()).toBeVisible();
    await expect(page.getByText(/not a forecast|not validated on local patients/i).first()).toBeVisible();
    // cautions: the diabetes model was trained on women only (this patient is a man) and a glucose of 520 is far outside its data
    await expect(page.getByText(/trained only on women/)).toBeVisible();
    await expect(page.getByText(/Unusual compared with the training data/)).toBeVisible();
  });

  test("a score built on missing measurements says which ones were assumed, next to the kidney guideline result", async ({ as }) => {
    const page = await as("doctor");
    await assess(page, "Muhammad Imran");
    const kidney = page.getByRole("article", { name: "Chronic kidney disease" });
    await expect(kidney.getByText(/Model score/)).toBeVisible();
    await expect(kidney.getByText(/Not measured, so assumed typical of patients without the condition/)).toBeVisible();
    await expect(kidney.getByText(/eGFR \d+(\.\d)? mL\/min/).first()).toBeVisible();
    await expect(kidney.getByText("CKD-EPI 2021 / KDIGO")).toBeVisible();
  });

  test("the what-if panel shows how a different value changes each score", async ({ as }) => {
    const page = await as("doctor");
    await assess(page, "Usman Tariq");

    const panel = page.getByRole("region", { name: "What if" });
    await panel.getByLabel(/Glucose \(mg\/dL\)/).fill("110");
    await panel.getByRole("button", { name: "Compare" }).click();
    await expect(panel.getByText("→").first()).toBeVisible({ timeout: 20_000 });
    await expect(panel.getByText("Type 2 diabetes")).toBeVisible();
    await expect(panel.getByText(/Illustrative only/)).toBeVisible();
  });

  test("the assessment can be followed up, and appears in the patient's history on the next step", async ({ as }) => {
    const page = await as("doctor");
    await assess(page, "Hamza Raza");

    await page.getByRole("button", { name: "Add follow-up" }).click();
    await page.getByLabel("What needs to happen").fill("Repeat the risk assessment after the next lab results");
    await page.getByRole("button", { name: "Save follow-up" }).click();
    await expect(page.getByText(/Follow-up saved/)).toBeVisible();

    await page.getByRole("button", { name: "Suggested actions" }).click();
    await expect(page.getByText("Suggested next steps for Hamza Raza")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Assessment history" })).toBeVisible();
    await expect(page.getByText("this assessment")).toBeVisible();
    await expect(page.getByText(/not orders/)).toBeVisible();
  });

  test("assessing the same patient twice within a few seconds is refused with the time to wait", async ({ as }) => {
    const page = await as("doctor");
    await assess(page, "Mariam Aslam");

    await page.getByRole("button", { name: "Back" }).click();
    await page.getByRole("button", { name: "Run risk assessment" }).click();
    await expect(page.getByText(/Wait \d+ seconds? before running another assessment for this patient/)).toBeVisible({ timeout: 10_000 });
  });

  test("only doctors can run an assessment: the API refuses a receptionist", async ({ as }) => {
    const page = await as("receptionist");
    await page.goto("/");
    const token = await page.evaluate(() => localStorage.getItem("medpilot.token"));
    const response = await page.request.post("/api/predictive/patients/1/assess", { headers: { Authorization: `Bearer ${token}` }, data: {} });
    expect([401, 403, 404]).toContain(response.status());
  });
});
