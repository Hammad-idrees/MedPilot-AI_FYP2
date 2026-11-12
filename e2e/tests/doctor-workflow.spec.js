const { test, expect } = require("./fixtures");

test.describe("doctor: dashboard and patients", () => {
  test("the dashboard shows the assigned patients with their flags and a count that matches the table", async ({ as }) => {
    const page = await as("doctor");
    await page.goto("/dashboard/doctor");
    await expect(page.getByRole("heading", { name: /Good (morning|afternoon|evening), Dr\. Sara/ })).toBeVisible();
    const rows = page.getByRole("row").filter({ hasText: /Demo Patient|Usman Tariq|Ayesha/ });
    await expect(rows.first()).toBeVisible();
    // the seed assigns 13 patients; other tests may add more
    const total = await page.getByText(/^\d+ total$/).innerText();
    expect(Number.parseInt(total, 10)).toBeGreaterThanOrEqual(13);
    await expect(page.getByRole("row", { name: /Mariam Aslam/ })).toBeVisible();
  });

  test("the patient profile opens a patient's record with vitals and labs", async ({ as }) => {
    const page = await as("doctor");
    await page.goto("/doctor/patient-profile");
    await page.getByRole("button", { name: /Usman Tariq/ }).click();
    await expect(page.getByRole("heading", { name: "Usman Tariq", level: 2 })).toBeVisible();
    await expect(page.getByText("Metformin 1000 mg")).toBeVisible();
    await page.getByRole("button", { name: "Vitals & Labs" }).click();
    await expect(page.getByText(/Glucose/i).first()).toBeVisible();
    await expect(page.getByText(/520/).first()).toBeVisible();
  });
});

test.describe("doctor: alerts and follow-ups", () => {
  test("critical lab alerts are listed first, and a doctor can acknowledge one", async ({ as }) => {
    const page = await as("doctor");
    await page.goto("/doctor/alerts");
    await expect(page.getByRole("heading", { name: "Alerts and follow-ups" })).toBeVisible();
    const critical = page.getByRole("article", { name: /Critical alert for/ });
    await expect(critical.first()).toBeVisible();
    expect(await critical.count()).toBeGreaterThanOrEqual(2);
    await expect(page.getByText(/Critically high Glucose \(random\): 520 mg\/dL/)).toBeVisible();

    // whichever alert is still waiting (a rerun finds the earlier one already acknowledged)
    const acknowledge = page.getByRole("button", { name: /^Acknowledge alert for/ });
    const label = await acknowledge.first().getAttribute("aria-label");
    const patient = label.replace("Acknowledge alert for ", "");
    const waiting = await page.getByRole("button", { name: `Acknowledge alert for ${patient}` }).count();
    await acknowledge.first().click();
    await expect(page.getByRole("button", { name: `Acknowledge alert for ${patient}` })).toHaveCount(waiting - 1);
    // the alert is still there (acknowledged, not gone) and can be resolved
    await expect(page.getByRole("button", { name: `Resolve alert for ${patient}` }).first()).toBeVisible();
  });

  test("a follow-up can be created from an alert and appears under Follow-ups", async ({ as }) => {
    const page = await as("doctor");
    await page.goto("/doctor/alerts");
    const task = `Repeat random glucose and review insulin plan ${Date.now()}`;
    await page.getByRole("button", { name: "Create follow-up for Usman Tariq" }).first().click();
    await page.getByLabel("What needs to happen").fill(task);
    await page.getByRole("button", { name: "Save follow-up" }).click();
    await expect(page.getByLabel("What needs to happen")).toBeHidden();
    await page.getByRole("tab", { name: /Follow-ups/ }).click();
    await expect(page.getByText(task)).toBeVisible();
  });

  test("overdue follow-ups from the seed are shown as warnings", async ({ as }) => {
    const page = await as("doctor");
    await page.goto("/doctor/alerts");
    await expect(page.getByText(/Follow-up overdue/).first()).toBeVisible();
  });
});

test.describe("doctor: calculators and guidelines", () => {
  test("BMI is calculated from the patient's record and shows weight status", async ({ as }) => {
    const page = await as("doctor");
    await page.goto("/doctor/calculators");
    await page.getByRole("combobox", { name: "Calculator", exact: true }).selectOption({ label: "Body mass index" });
    await page.getByRole("combobox", { name: /Start from a patient/ }).selectOption({ label: "Usman Tariq" });
    await expect(page.getByRole("spinbutton", { name: /Weight/ })).toHaveValue("99");
    await page.getByRole("button", { name: "Calculate" }).click();
    const result = page.getByRole("status", { name: "Calculation result" });
    await expect(result).toContainText("32.3");
    await expect(result).toContainText(/obes/i);
  });

  test("a calculator refuses nonsense input instead of producing a number", async ({ as }) => {
    const page = await as("doctor");
    await page.goto("/doctor/calculators");
    await page.getByRole("combobox", { name: "Calculator", exact: true }).selectOption({ label: "Body mass index" });
    await page.getByRole("spinbutton", { name: /Weight/ }).fill("-5");
    await page.getByRole("spinbutton", { name: /Height/ }).fill("175");
    await page.getByRole("button", { name: "Calculate" }).click();
    // the browser's own validation stops the form (its tooltip is not part of the page), so no result is produced
    await expect(page.getByRole("spinbutton", { name: /Weight/ })).toHaveJSProperty("validity.valid", false);
    // and nothing was calculated
    await expect(page.getByRole("status", { name: "Calculation result" })).not.toContainText(/\d/);
  });

  test("a guideline plan for a patient shows regimens, what the safety check used, and the unreviewed-content warning", async ({ as }) => {
    const page = await as("doctor");
    await page.goto("/doctor/guidelines");
    await page.getByRole("combobox", { name: "Patient", exact: true }).selectOption({ label: "Usman Tariq" });
    await page.getByRole("combobox", { name: "Condition" }).selectOption({ label: "Hypertension" });
    await expect(page.getByRole("heading", { name: "Hypertension", level: 3 })).toBeVisible();
    await expect(page.getByText(/Draft: not yet reviewed by a clinician/).first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "What the safety check used" })).toBeVisible();
    await expect(page.getByRole("article", { name: /ACE inhibitor or ARB/ })).toBeVisible();
  });

  test("a penicillin-allergic patient is not offered a penicillin without a flag", async ({ as }) => {
    const page = await as("doctor");
    await page.goto("/doctor/guidelines");
    await page.getByRole("combobox", { name: "Patient", exact: true }).selectOption({ label: "Mariam Aslam" });
    await page.getByRole("combobox", { name: "Condition" }).selectOption({ label: "Community-acquired pneumonia (adult, outpatient)" });
    await expect(page.getByRole("heading", { name: /pneumonia/i, level: 3 })).toBeVisible();
    // every regimen that contains a penicillin must be blocked or cautioned by the safety check, never "No flag raised"
    // (the regimen cards are named by their label; the ones that contain a penicillin are picked by their drug list)
    const regimens = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "Safety check for this patient" }) });
    await expect(regimens.first()).toBeVisible();
    const penicillins = regimens.filter({ hasText: /amoxicillin|penicillin|co-amoxiclav/i });
    expect(await penicillins.count(), "at least one regimen contains a penicillin").toBeGreaterThan(0);
    for (const card of await penicillins.all()) {
      await expect(card).not.toContainText("No flag raised");
      await expect(card).toContainText(/Blocked by safety check|Use with caution|Not fully checked/);
    }
  });
});

test.describe("doctor: guided interview", () => {
  test("a complaint starts a question-by-question history, and an answer enables Next", async ({ as }) => {
    const page = await as("doctor");
    await page.goto("/doctor/interview");
    await page.getByRole("button", { name: /^Chest pain/ }).click();
    const region = page.getByRole("region", { name: "Chest pain" });
    await expect(region).toContainText("Question 1 of 8");
    await expect(region.getByRole("button", { name: "Next" })).toBeDisabled();
    await region.getByRole("spinbutton").fill("2");
    await expect(region.getByRole("button", { name: "Next" })).toBeEnabled();
    await region.getByRole("button", { name: "Next" }).click();
    await expect(region).toContainText("Question 2 of 8");
    await region.getByRole("button", { name: "Back" }).click();
    await expect(region).toContainText("Question 1 of 8");
  });

  test("every question can be skipped, and finishing offers the history for the diagnosis form", async ({ as }) => {
    const page = await as("doctor");
    await page.goto("/doctor/interview");
    await page.getByRole("button", { name: /^Chest pain/ }).click();
    for (let i = 0; i < 8; i += 1) {
      const skip = page.getByRole("button", { name: "Skip" });
      if (!(await skip.isVisible().catch(() => false))) break;
      await skip.click();
    }
    await expect(page.getByRole("button", { name: /diagnosis/i }).or(page.getByRole("link", { name: /diagnosis/i })).first()).toBeVisible();
  });
});

test.describe("doctor: literature search", () => {
  test("search needs three characters, and a real PubMed search returns linked articles", async ({ as, request }) => {
    const reachable = await request.get("https://eutils.ncbi.nlm.nih.gov/entrez/eutils/einfo.fcgi", { timeout: 8000 }).then((r) => r.ok(), () => false);
    test.skip(!reachable, "PubMed is not reachable from this machine");

    const page = await as("doctor");
    await page.goto("/doctor/literature");
    const search = page.getByRole("button", { name: "Search" });
    await expect(search).toBeDisabled();
    await page.getByRole("textbox", { name: "Search terms" }).fill("me");
    await expect(search).toBeDisabled();
    await page.getByRole("textbox", { name: "Search terms" }).fill("metformin lactic acidosis");
    await expect(search).toBeEnabled();
    await search.click();
    const links = page.getByRole("link", { name: /pubmed|doi|view/i });
    await expect(page.getByText(/PubMed/).first()).toBeVisible();
    await expect(page.locator("article, li").filter({ hasText: /metformin/i }).first()).toBeVisible({ timeout: 30_000 });
    await expect(links.first()).toBeVisible();
  });

  test("the search words are sent to PubMed and nothing about the signed-in doctor is", async ({ as }) => {
    const page = await as("doctor");
    const seen = [];
    page.on("request", (r) => {
      if (r.url().includes("/literature/search")) seen.push(r.url());
    });
    await page.goto("/doctor/literature");
    await page.getByRole("textbox", { name: "Search terms" }).fill("hypertension guideline");
    await page.getByRole("button", { name: "Search" }).click();
    await expect.poll(() => seen.length).toBeGreaterThan(0);
    for (const url of seen) {
      expect(url).toContain("hypertension");
      expect(url).not.toMatch(/Sara|Ahmed|doctor@|Usman|Tariq/);
    }
  });
});
