const { test, expect } = require("./fixtures");

// The diagnosis page against the real stack: the statistical model in ai-engine, the backend and the seeded demo patients.
// The optional AI explanation is never pressed here (it is a paid API call); the tests check that it is not called by itself.

async function openCase(page, patientName) {
  await page.goto("/doctor/clinical-support");
  const select = page.getByRole("combobox", { name: /Assigned patient/ });
  const option = select.locator("option", { hasText: patientName });
  await expect(option).toHaveCount(1);
  await select.selectOption(await option.getAttribute("value"));
}

async function fillCase(page, { complaint, symptoms, vitals = "" }) {
  await page.getByLabel(/Chief complaint/).fill(complaint);
  await page.getByLabel(/Symptoms \(comma separated\)/).fill(symptoms);
  if (vitals) await page.getByLabel(/^Vitals/).fill(vitals);
}

test.describe("clinical support: statistical diagnosis model", () => {
  test("a dengue-like case is ranked by the local model with probabilities, the symptoms it read and every lab result accounted for", async ({ as }) => {
    const page = await as("doctor");
    const aiCalls = [];
    page.on("request", (r) => r.url().includes("/ai-explanation") && r.method() === "POST" && aiCalls.push(r.url()));

    await openCase(page, "Usman Tariq");
    await fillCase(page, {
      complaint: "Fever for 4 days",
      symptoms: "high fever, pain behind the eyes, joint pain, rash, no cough, body feels heavy",
      vitals: "Temp 102.6 F, HR 104, SpO2 97%",
    });
    const attachAll = page.getByRole("button", { name: "Attach all" });
    if (await attachAll.isVisible()) await attachAll.click();

    const started = Date.now();
    await page.getByRole("button", { name: "Run diagnosis" }).click();
    const bars = page.getByRole("list", { name: "Most likely diseases" });
    await expect(bars).toBeVisible({ timeout: 30_000 });
    test.info().annotations.push({ type: "diagnosis seconds", description: ((Date.now() - started) / 1000).toFixed(1) });

    const report = page.getByRole("article", { name: "Diagnosis report" });
    await expect(report.getByText("MedPilot statistical model")).toBeVisible();
    // the top three are shown; the full nine on request
    await expect(bars.getByRole("listitem")).toHaveCount(3);
    await report.getByRole("button", { name: /^Show all \d+$/ }).click();
    expect(await bars.getByRole("listitem").count()).toBeGreaterThan(3);
    await expect(report.getByRole("heading", { name: /Dengue fever/ }).first()).toBeVisible();
    // never written as certain
    await expect(report.getByText("100%", { exact: true })).toHaveCount(0);

    // what the model understood
    await expect(report.getByText("No cough", { exact: true })).toBeVisible();
    await expect(report.getByText("body feels heavy", { exact: true })).toBeVisible();
    await expect(report.getByText(/High fever \(temperature 39\.2 C\)/)).toBeVisible();

    // every selected lab result is listed as used or not used
    await expect(report.getByText(/were given to the model|No lab report was selected/)).toBeVisible();

    // the AI is optional and was not called
    await expect(report.getByRole("button", { name: /Add AI explanation/ })).toBeVisible();
    expect(aiCalls).toEqual([]);
  });

  test("too few recognisable symptoms gives no probability and says why", async ({ as }) => {
    const page = await as("doctor");
    await openCase(page, "Mariam Aslam");
    await fillCase(page, { complaint: "Unwell", symptoms: "body feels heavy" });
    await page.getByRole("button", { name: "Run diagnosis" }).click();
    await expect(page.getByText("Not enough symptoms for a probability")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("button", { name: "Save Report" })).toHaveCount(0);
  });

  test("the model card shows the evaluation and closes with Escape", async ({ as }) => {
    const page = await as("doctor");
    await openCase(page, "Hamza Raza");
    await fillCase(page, { complaint: "Cough and fever", symptoms: "fever, cough, chest pain, breathlessness" });
    await page.getByRole("button", { name: "Run diagnosis" }).click();
    await page.getByRole("button", { name: "Model card" }).click();
    const dialog = page.getByRole("dialog", { name: /Model card/ });
    await expect(dialog.getByRole("heading", { name: "Model comparison" })).toBeVisible({ timeout: 15_000 });
    await expect(dialog.getByText(/\(selected\)/)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  });
});
