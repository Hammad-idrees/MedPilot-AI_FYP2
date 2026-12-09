// The doctor voice assistant in a real browser against the real API, with the model played by the test (fakeClaude.js, fakeGemini.js).
// Run: E2E_DEMO_PASSWORD=... npx playwright test voice.spec.js --project=voice
const { test, expect } = require("./fixtures");
const { installFakeClaude } = require("./fakeClaude");
const { installFakeGemini } = require("./fakeGemini");

// Most tests run the text-model mode (Grok or Claude; needs no Google key); the Gemini Live mode has its own test at the end.
const installFakeVoice = installFakeClaude;

const card = (page) => page.getByRole("region", { name: "Voice result" });
const talk = (page) => page.getByRole("button", { name: "Talk to MedPilot" });

async function startVoice(page, options) {
  const gemini = await installFakeVoice(page, options);
  await page.goto("/dashboard/doctor");
  await talk(page).click();
  return gemini;
}

// Morning round, then open the first patient: afterwards "Voice patient: <name>" is set. Returns that name.
async function openFirstPatient(page, gemini) {
  await gemini.say("morning_round");
  const first = (await card(page).getByRole("listitem").first().locator("p").first().innerText()).replace(/^\d+\.\s*/, "");
  await gemini.say("open_priority_patient", { rank: 1 });
  await expect(page).toHaveURL(/\/doctor\/patient-profile/);
  await expect(page.getByText(`Voice patient: ${first}`)).toBeVisible();
  return first;
}

const patientPosts = (page, pattern) => {
  const seen = [];
  page.on("request", (r) => r.method() === "POST" && pattern.test(r.url()) && seen.push(r.url()));
  return seen;
};

test.describe("voice assistant", () => {
  test("E1 starts a session without an error", async ({ as }) => {
    const page = await as("doctor");
    await startVoice(page);
    await expect(page.getByRole("button", { name: "Listening" })).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("E2 morning round shows the top patients with reasons and tells the model no names", async ({ as }) => {
    const page = await as("doctor");
    const gemini = await startVoice(page);
    const result = await gemini.say("morning_round");
    await expect(card(page).getByRole("heading", { name: "Morning round" })).toBeVisible();
    expect(await card(page).getByRole("listitem").count()).toBeGreaterThan(0);
    const names = await card(page).locator("li p.truncate").allInnerTexts();
    expect(names.length).toBeGreaterThan(0);
    for (const line of names) expect(JSON.stringify(result)).not.toContain(line.replace(/^\d+\.\s*/, ""));
    expect(result.patients[0]).toMatchObject({ rank: 1 });
  });

  test("E3 'open the first one' opens the patient profile and sets the voice patient", async ({ as }) => {
    const page = await as("doctor");
    const gemini = await startVoice(page);
    await openFirstPatient(page, gemini);
  });

  test("E4 a medication check on the voice patient shows a safety card", async ({ as }) => {
    const page = await as("doctor");
    const gemini = await startVoice(page);
    await openFirstPatient(page, gemini);
    const result = await gemini.say("check_medication", { drugs: [{ drugName: "Ibuprofen", dose: "400 mg", frequency: "twice daily" }] });
    await expect(card(page).getByRole("heading", { name: "Medication safety" })).toBeVisible();
    expect(result).toHaveProperty("verdict");
  });

  test("E5 an unknown drug is never reported as safe", async ({ as }) => {
    const page = await as("doctor");
    const gemini = await startVoice(page);
    await openFirstPatient(page, gemini);
    const result = await gemini.say("check_medication", { drugs: [{ drugName: "xyzabc" }] });
    expect(result.fullyChecked).toBe(false);
    expect(result.verdict).toMatch(/cannot be called safe/);
    await expect(card(page).getByText(/Not everything could be checked/)).toBeVisible();
    await expect(card(page).getByText("No problem was found by the rules.")).toHaveCount(0);
  });

  test("E6 a diagnosis from spoken symptoms", async ({ as }) => {
    const page = await as("doctor");
    const gemini = await startVoice(page);
    await openFirstPatient(page, gemini);
    const result = await gemini.say("run_diagnosis", { chiefComplaint: "fever", symptoms: ["fever", "headache"], daysOfIllness: 3 });
    await expect(card(page).getByRole("heading", { name: "Differential diagnosis" })).toBeVisible();
    // ranked diagnoses come with a note; a model that is not confident enough says so instead
    expect(result).toHaveProperty("differentials");
    expect(result.note || result.message).toBeTruthy();
    await expect(card(page).getByText(/Symptoms heard: fever, headache/)).toBeVisible();
  });

  test("E7 vitals are saved only after the doctor presses Save", async ({ as }) => {
    const page = await as("doctor");
    const gemini = await startVoice(page);
    await openFirstPatient(page, gemini);
    const posts = patientPosts(page, /\/clinical-data\/vitals/);

    const result = await gemini.say("record_vitals", { systolicBp: 140, diastolicBp: 90, temperatureF: 101 });
    expect(result.status).toBe("waiting_for_doctor");
    await expect(card(page).getByRole("heading", { name: "Save vital signs?" })).toBeVisible();
    await expect(card(page).locator("input").nth(0)).toHaveValue("140");
    expect(posts).toHaveLength(0); // nothing is written yet

    await card(page).getByRole("button", { name: "Save" }).click();
    await expect(card(page).getByRole("heading", { name: "Vital signs saved" })).toBeVisible();
    expect(posts).toHaveLength(1);
    await expect.poll(() => gemini.texts().some((t) => /pressed Save/.test(t))).toBe(true); // the model is told
  });

  test("E8 a risk assessment runs only after Save", async ({ as }) => {
    const page = await as("doctor");
    const gemini = await startVoice(page);
    await openFirstPatient(page, gemini);
    const posts = patientPosts(page, /\/predictive\/patients\/\d+\/assess/);

    expect((await gemini.say("assess_risk")).status).toBe("waiting_for_doctor");
    await expect(card(page).getByRole("heading", { name: "Run and save a risk assessment?" })).toBeVisible();
    expect(posts).toHaveLength(0);

    await card(page).getByRole("button", { name: "Save" }).click();
    await expect(card(page).getByRole("heading", { name: "Risk assessment saved" })).toBeVisible({ timeout: 60_000 });
    expect(posts).toHaveLength(1);
  });

  test("E9 with no voice patient a patient tool asks for one and shows no card", async ({ as }) => {
    const page = await as("doctor");
    const gemini = await startVoice(page);
    await openFirstPatient(page, gemini);
    await page.getByRole("button", { name: "Clear voice patient" }).click();
    const result = await gemini.say("check_medication", { drugs: [{ drugName: "Ibuprofen" }] });
    expect(result.error).toMatch(/No patient is selected/);
    await expect(card(page)).toHaveCount(0);
  });

  test("E10 the voice patient follows the patient chosen on the Medication Safety page", async ({ as }) => {
    const page = await as("doctor");
    const gemini = await installFakeVoice(page);
    await page.goto("/doctor/medication-safety");
    const options = page.getByRole("combobox", { name: "Patient" }).locator("option");
    await expect.poll(() => options.count()).toBeGreaterThan(1);
    const labels = await options.allInnerTexts();
    const chosen = labels[labels.length - 1]; // "Name — ID #n"
    const name = chosen.split(" — ")[0].trim();
    await page.getByRole("combobox", { name: "Patient" }).selectOption({ label: chosen });
    await expect(page.getByText(`Voice patient: ${name}`)).toBeVisible();

    await talk(page).click();
    await gemini.say("check_medication", { drugs: [{ drugName: "Ibuprofen" }] });
    await expect(card(page).getByText(new RegExp(name))).toBeVisible();
  });

  test("E11 a server without a model key shows a clear message", async ({ as }) => {
    const page = await as("doctor");
    await startVoice(page, { claudeStatus: 503, claudeBody: { message: "The voice assistant is not configured (XAI_API_KEY is not set)." } });
    await page.getByLabel("Type a request").fill("who needs me first?");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByRole("alert")).toContainText(/not configured/);
    await expect(page.getByRole("button", { name: "Listening" })).toBeVisible(); // the doctor can try again
  });

  test("E12 only doctors get the voice assistant", async ({ as }) => {
    const page = await as("receptionist");
    await page.goto("/");
    await page.waitForLoadState("networkidle").catch(() => {});
    await expect(talk(page)).toHaveCount(0);
  });

  test("E13 on a narrow screen the voice card stays inside the window", async ({ as }) => {
    const page = await as("doctor");
    await page.setViewportSize({ width: 420, height: 800 });
    const gemini = await startVoice(page);
    await gemini.say("morning_round");
    const box = await card(page).boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(420);
    expect(box.height).toBeLessThanOrEqual(800 * 0.6 + 1);
  });

  test("E14 the dashboard list works without speaking", async ({ as }) => {
    const page = await as("doctor");
    await page.goto("/dashboard/doctor");
    await page.getByRole("button", { name: "Load priority list" }).click();
    const rows = page.locator("section", { hasText: "Ask “Who needs me first today?”" }).getByRole("listitem");
    await expect(rows.first()).toBeVisible();
    await rows.first().getByRole("button", { name: "Open" }).click();
    await expect(page).toHaveURL(/\/doctor\/patient-profile/);
    await expect(page.getByText(/Voice patient:/)).toBeVisible();
  });

  test("E15 a browser that cannot hear the doctor says so and still takes typed requests", async ({ as }) => {
    const page = await as("doctor");
    const model = await startVoice(page);
    await expect(page.getByText(/cannot hear you/)).toBeVisible();
    expect((await model.say("morning_round")).patients).toBeDefined();
  });

  test("E16 the doctor can talk to Gemini Live when that is the configured model", async ({ as }) => {
    const page = await as("doctor");
    const gemini = await installFakeGemini(page);
    await page.goto("/dashboard/doctor");
    await talk(page).click();
    await expect(page.getByRole("button", { name: "Listening" })).toBeVisible();
    await expect(page.getByLabel("Type a request")).toHaveCount(0); // typed requests are the text-model mode's
    expect((await gemini.say("morning_round")).patients).toBeDefined();
  });

  test("E18 a briefing reads the stored record, shows ranked items and sends the model no names", async ({ as }) => {
    const page = await as("doctor");
    const gemini = await startVoice(page);
    const name = await openFirstPatient(page, gemini);
    const writes = patientPosts(page, /\/api\/(clinical-data|predictive\/patients)/);
    const result = await gemini.say("patient_briefing");
    await expect(card(page).getByRole("heading", { name: "Patient briefing" })).toBeVisible();
    await expect(card(page).getByText(/Last visit:/)).toBeVisible();
    expect(result.items.length).toBeGreaterThan(0);
    expect(result.counts).toHaveProperty("critical");
    expect(JSON.stringify(result)).not.toContain(name);
    expect(writes).toHaveLength(0); // a briefing only reads
  });

  test("E19 a briefing with no voice patient asks for one and shows no card", async ({ as }) => {
    const page = await as("doctor");
    const gemini = await startVoice(page);
    const result = await gemini.say("patient_briefing");
    expect(result.error).toMatch(/No patient is selected/);
    await expect(card(page)).toHaveCount(0);
  });

  test("E20 a spoken interview: narrate, correct, ask the gaps, finish, and hand over to the diagnosis", async ({ as }) => {
    const page = await as("doctor");
    const gemini = await startVoice(page);
    const started = await gemini.say("start_interview", { complaint: "chest pain" });
    await expect(card(page).getByRole("heading", { name: "Guided interview" })).toBeVisible();
    expect(started.questions.length).toBeGreaterThan(3);
    expect(started.next.id).toBe("duration");

    // The doctor narrates several facts at once; one of them is not a valid answer and is reported back, not guessed.
    const first = await gemini.say("answer_interview", { answers: [{ questionId: "duration", value: "3" }, { questionId: "now", value: "yes" }, { questionId: "onset", value: "whenever" }] });
    expect(first.accepted).toEqual(["duration", "now"]);
    expect(first.rejected.map((r) => r.id)).toEqual(["onset"]);
    await expect(card(page).getByText("3 hours")).toBeVisible();

    // A correction overwrites the earlier answer.
    await gemini.say("answer_interview", { answers: [{ questionId: "duration", value: "5" }] });
    await expect(card(page).getByText("5 hours")).toBeVisible();
    await expect(card(page).getByText("3 hours")).toHaveCount(0);

    const writes = patientPosts(page, /\/api\/(clinical-data|predictive\/patients)/);
    const done = await gemini.say("finish_interview");
    await expect(card(page).getByRole("heading", { name: "Interview summary" })).toBeVisible();
    await expect(card(page).getByText("Chief complaint")).toBeVisible();
    expect(done.chiefComplaint).toBeTruthy();
    expect(done.redFlags).toBeDefined();
    expect(writes).toHaveLength(0); // an interview writes nothing about a patient

    await card(page).getByRole("button", { name: /diagnosis/i }).click();
    await expect(page).toHaveURL(/\/doctor\/clinical-support/);
  });

  test("E21 finishing before anything is answered, or with no interview open, is refused", async ({ as }) => {
    const page = await as("doctor");
    const gemini = await startVoice(page);
    expect((await gemini.say("finish_interview")).error).toMatch(/No interview is open/);
    await gemini.say("start_interview", { complaint: "fever" });
    expect((await gemini.say("finish_interview")).error).toMatch(/Nothing has been answered/);
    expect((await gemini.say("start_interview", { complaint: "toothache" })).error).toMatch(/Available:/);
  });

  // Needs the real backend with XAI_API_KEY (or ANTHROPIC_API_KEY) set: E2E_LIVE_CHAT=1. It spends a few cents.
  test("E17 the live model answers a typed request by running the real tool", async ({ as }) => {
    test.skip(!process.env.E2E_LIVE_CHAT, "set E2E_LIVE_CHAT=1 (and XAI_API_KEY or ANTHROPIC_API_KEY on the backend) to run");
    const page = await as("doctor");
    await page.addInitScript(() => {
      delete window.SpeechRecognition;
      delete window.webkitSpeechRecognition;
    });
    await page.goto("/dashboard/doctor");
    await talk(page).click();
    await page.getByLabel("Type a request").fill("Who needs me first today?");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(card(page).getByRole("heading", { name: "Morning round" })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("alert")).toHaveCount(0);
  });
});
