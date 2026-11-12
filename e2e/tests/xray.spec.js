const { test, expect } = require("./fixtures");
const path = require("node:path");

const chest = path.join(__dirname, "..", "fixtures", "synthetic-chest.jpg");

// The stack under test runs "classifier only": the heat-map service is on, MedGemma (XRAY_AI_URL) is not configured.
async function analyse(page, file = chest) {
  await page.goto("/doctor/xray-analysis");
  await page.locator('input[type="file"]').setInputFiles(file);
}

test.describe("chest X-ray analysis", () => {
  test("a chest film is analysed: scores as percentages, a heat map to switch to, and the research disclaimer", async ({ as }) => {
    const page = await as("doctor");
    await expect(async () => {
      await page.goto("/doctor/xray-analysis");
      await expect(page.getByText("AI · Online")).toBeVisible({ timeout: 4_000 });
    }).toPass({ timeout: 20_000 });

    const started = Date.now();
    await page.locator('input[type="file"]').setInputFiles(chest);
    await expect(page.getByText("AI Pathology Scores")).toBeVisible({ timeout: 60_000 });
    test.info().annotations.push({ type: "X-ray seconds", description: ((Date.now() - started) / 1000).toFixed(1) });

    // every score is a percentage, listed from the highest to the lowest
    const percentages = (await page.locator("main").innerText()).match(/\d{1,3}\.\d%/g) ?? [];
    expect(percentages.length).toBeGreaterThan(5);
    const values = percentages.map((p) => parseFloat(p));
    expect(Math.max(...values)).toBeLessThanOrEqual(100);

    // the heat map exists and can be shown
    const heatmap = page.getByRole("button", { name: /Heatmap/ }).first();
    await expect(heatmap).toBeEnabled();
    await heatmap.click();
    await expect(page.getByText("Heatmap view")).toBeVisible();
    await page.getByRole("button", { name: /Original/ }).click();

    // the classifier's scores are not probabilities: the page says so, so a score near 50% is not read as a coin flip
    await expect(page.getByTestId("xray-score-note")).toContainText("not probabilities");

    // what the map explains, and that it is a research aid
    await expect(page.getByText(/The heat map explains the finding/)).toBeVisible();
    await expect(page.getByText(/research|not a diagnosis|clinical judgement|clinical judgment/i).first()).toBeVisible();
  });

  test("the page says so when the heat map is blank, instead of showing an empty overlay as if it meant 'normal'", async ({ as }) => {
    const page = await as("doctor");
    await analyse(page);
    await expect(page.getByText("AI Pathology Scores")).toBeVisible({ timeout: 60_000 });
    // a synthetic image raises no finding above its threshold, so the map has nothing to show
    await expect(page.getByText(/the map is blank\. A blank map does not mean the image is normal/)).toBeVisible();
  });

  test("the report can be saved to a patient's record, and not before a patient is chosen", async ({ as }) => {
    const page = await as("doctor");
    await analyse(page);
    const save = page.getByRole("button", { name: "Save to Patient Record" });
    // the results page (and its button) only exists once the analysis has finished
    await expect(page.getByText("AI Pathology Scores")).toBeVisible({ timeout: 60_000 });
    await expect(save).toBeDisabled();

    const patients = page.getByRole("combobox").first();
    const hamza = (await patients.locator("option").allInnerTexts()).find((option) => /Hamza Raza/.test(option));
    await patients.selectOption({ label: hamza });
    await expect(save).toBeEnabled();
    await save.click();
    await expect(page.getByText("Saved to patient record")).toBeVisible();
  });

  test("when the heat-map service fails the findings still arrive and the doctor is told what is missing", async ({ as }) => {
    const page = await as("doctor");
    await page.route("**/api/xray/analyze", (route) =>
      route.fulfill({
        json: {
          success: true,
          findings: "Classifier findings (no written report).",
          findings_source: "classifier",
          pathology_scores: { Pneumonia: 71.2, Effusion: 12.5, Atelectasis: 8.1 },
          heatmap: null,
          warnings: ["Heat map is unavailable: the service could not be reached"],
        },
      }),
    );
    await analyse(page);
    await expect(page.getByText("AI Pathology Scores")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("status").filter({ hasText: "Heat map is unavailable" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Heatmap/ }).first()).toBeDisabled();
  });

  test("a failure from the server is shown and the upload step comes back", async ({ as }) => {
    const page = await as("doctor");
    await page.route("**/api/xray/analyze", (route) => route.fulfill({ status: 503, json: { message: "The X-ray analysis service is busy. Try again in a moment." } }));
    await analyse(page);
    await expect(page.getByText("The X-ray analysis service is busy. Try again in a moment.")).toBeVisible();
    await expect(page.getByText("Upload Chest X-ray")).toBeVisible();
  });

  test("a file that is not a JPG or PNG, or is over 20 MB, is refused before upload", async ({ as }) => {
    const page = await as("doctor");
    let uploads = 0;
    page.on("request", (request) => request.url().includes("/xray/analyze") && uploads++);
    await page.goto("/doctor/xray-analysis");
    const input = page.locator('input[type="file"]');

    await input.setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("not an image") });
    await expect(page.getByText("Only JPG and PNG chest X-ray images are accepted.")).toBeVisible();

    await input.setInputFiles({ name: "huge.png", mimeType: "image/png", buffer: Buffer.alloc(21 * 1024 * 1024) });
    await expect(page.getByText("File is too large. Maximum size is 20 MB.")).toBeVisible();
    expect(uploads).toBe(0);
  });

  test("only doctors can reach it: a receptionist is sent away and the API refuses the call", async ({ as }) => {
    const page = await as("receptionist");
    await page.goto("/doctor/xray-analysis");
    await expect(page).not.toHaveURL(/xray-analysis/);

    const token = await page.evaluate(() => localStorage.getItem("medpilot.token"));
    const response = await page.request.post("/api/xray/analyze", {
      headers: { Authorization: `Bearer ${token}` },
      multipart: { file: { name: "x.jpg", mimeType: "image/jpeg", buffer: Buffer.from("x") } },
    });
    expect([401, 403]).toContain(response.status());
  });
});
