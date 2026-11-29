import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("../auth/context/AuthContext", () => ({ useAuth: () => ({ token: "t" }) }));
vi.mock("./services/decisionSupportService", () => ({ getTreatmentComparison: vi.fn(), getTreatmentAdvice: vi.fn(), suggestTreatment: vi.fn() }));

import * as api from "./services/decisionSupportService";
import { TreatmentComparison } from "./components/TreatmentComparison";
import { TreatmentPlanWithAi } from "./components/TreatmentPlanWithAi";
import { changeText, projectedText, eventText, GOAL_STATUS, measureLabels } from "./components/comparisonFormat";

const REVIEW = { reviewed: false, label: "Draft: not yet reviewed by a clinician", message: "Check doses." };
const DISCLAIMER =
  "These are average effects from published trials and reviews, not a prediction for this patient: an individual's response can be much larger or smaller. The figures have not been reviewed by a clinician.";

const source = { name: "Mearns et al., PLoS One 2015", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC4412636", population: "Adults already on metformin.", verification: "Read through a summarising tool." };

const sglt2 = {
  regimenId: "sglt2-add-on",
  label: "SGLT2 inhibitor (add-on)",
  drugs: ["Empagliflozin 10 mg"],
  estimate: { basis: "empagliflozin added to metformin", approximate: false, source, caveats: ["A population average: an individual patient's response can be much larger or smaller."] },
  unknownReason: null,
  expectedChange: { mean: -0.69, best: -0.81, worst: -0.57, unit: "percentage points" },
  projected: { mean: 7.81, best: 7.69, worst: 7.93 },
  goal: { status: "misses", text: "The average is not under 7%, even at the strong end of its published interval." },
  eventReduction: null,
  notes: [],
  safety: { status: "clear", flags: [] },
};
const metformin = {
  ...sglt2,
  regimenId: "metformin-first-line",
  label: "Metformin",
  drugs: ["Metformin 500 mg"],
  expectedChange: { mean: -1, approximate: true, unit: "percentage points" },
  projected: { mean: 7.5 },
  goal: { status: "reaches", text: "The average is under 7%; no interval was published for this average." },
  estimate: { ...sglt2.estimate, basis: "metformin on its own", approximate: true },
  safety: { status: "blocked", flags: [{ severity: "critical", message: "eGFR is under 30" }] },
};
const dual = {
  regimenId: "dual-start",
  label: "Two-drug start",
  drugs: ["Lisinopril 10 mg", "Amlodipine 5 mg"],
  estimate: null,
  unknownReason: "No average effect for this two-drug combination could be verified.",
  expectedChange: null,
  projected: null,
  goal: { status: "unknown", text: "No verified estimate, so no projection." },
  eventReduction: null,
  notes: [],
  safety: { status: "unchecked", flags: [] },
};

const diabetes = {
  matched: true,
  guidelineId: "type2-diabetes",
  guidelineName: "Type 2 diabetes mellitus",
  measure: "hba1c",
  goal: { text: "Goal: HbA1c under 7%, the usual target (the right target is individual)." },
  baseline: { value: 8.5, unit: "%", date: "2026-11-19T00:00:00Z", label: "HbA1c", ageDays: 10, stale: false, staleNote: null },
  missing: [],
  items: [metformin, sglt2],
  assumptions: ["The starting value is taken as the patient's level without these drugs. If the patient already takes treatment, the average change may not apply."],
  notes: [],
  disclaimer: DISCLAIMER,
  reviewStatus: REVIEW,
};

const open = async () => {
  fireEvent.click(screen.getByRole("button", { name: /compare expected effect/i }));
};

beforeEach(() => vi.clearAllMocks());

describe("formatting", () => {
  test("changes read with a proper minus and their interval or lack of one", () => {
    expect(changeText("hba1c", sglt2.expectedChange)).toBe("−0.69 points (interval −0.81 to −0.57)");
    expect(changeText("hba1c", metformin.expectedChange)).toBe("about −1 point, rounded, no interval published");
    expect(changeText("bp", { systolic: -9.1, diastolic: -5.5 })).toBe("−9.1/−5.5 mmHg");
    expect(changeText("ldl", { percent: { min: 30, max: 49 } })).toBe("LDL falls 30% to 49%");
    expect(changeText("ldl", { percent: { min: 50, max: null } })).toBe("LDL falls at least 50%");
  });

  test("projected values", () => {
    expect(projectedText("hba1c", { mean: 7.81, best: 7.69, worst: 7.93 })).toBe("7.81% (7.69% to 7.93%)");
    expect(projectedText("hba1c", { mean: 7.5 })).toBe("about 7.5%");
    expect(projectedText("bp", { systolic: 140.9, diastolic: 89.5 })).toBe("140.9/89.5 mmHg");
    expect(projectedText("ldl", { atMost: 80 })).toBe("80 mg/dL or lower");
    expect(projectedText("ldl", { best: 81.6, worst: 112 })).toBe("81.6 to 112 mg/dL");
  });

  test("event estimate says relative, and names the outcome", () => {
    expect(eventText({ low: 0.158, high: null, outcome: "major cardiovascular events" })).toBe("about 16% fewer major cardiovascular events (relative, from trials)");
    expect(eventText({ low: 0.265, high: 0.396, outcome: "major vascular events" })).toBe("about 27% to 40% fewer major vascular events (relative, from trials)");
  });
});

describe("TreatmentComparison", () => {
  test("nothing is requested until the doctor asks", () => {
    render(<TreatmentComparison patientId="5" conditionId="type2-diabetes" />);
    expect(api.getTreatmentComparison).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /compare expected effect/i })).toHaveAttribute("aria-expanded", "false");
  });

  test("shows the standing caution first, then the starting value and each regimen", async () => {
    api.getTreatmentComparison.mockResolvedValue(diabetes);
    render(<TreatmentComparison patientId="5" conditionId="type2-diabetes" />);
    await open();
    expect(await screen.findByText(/not a prediction for this patient/i)).toBeInTheDocument();
    expect(screen.getByText(/Draft: not yet reviewed by a clinician/)).toBeInTheDocument();
    expect(screen.getByText(/Starting from/i)).toHaveTextContent(/HbA1c 8\.5%/);
    expect(api.getTreatmentComparison).toHaveBeenCalledWith("t", "5", { conditionId: "type2-diabetes" });

    const card = screen.getByRole("article", { name: /SGLT2 inhibitor/ });
    expect(within(card).getByText(/−0\.69 points \(interval −0\.81 to −0\.57\)/)).toBeInTheDocument();
    expect(within(card).getByText(/7\.81% \(7\.69% to 7\.93%\)/)).toBeInTheDocument();
    expect(within(card).getByText(/Average does not reach goal/)).toBeInTheDocument();
    expect(within(card).getByText(/empagliflozin added to metformin/i)).toBeInTheDocument();
  });

  test("the safety verdict sits beside the numbers, so the best-looking regimen is not mistaken for a safe one", async () => {
    api.getTreatmentComparison.mockResolvedValue(diabetes);
    render(<TreatmentComparison patientId="5" conditionId="type2-diabetes" />);
    await open();
    const card = await screen.findByRole("article", { name: /Metformin/ });
    expect(within(card).getByText(/Blocked by safety check/)).toBeInTheDocument();
    expect(within(card).getByText(/eGFR is under 30/)).toBeInTheDocument();
    expect(within(card).getByText(/shown for comparison only/i)).toBeInTheDocument();
    expect(within(card).queryByText(/Average reaches goal/)).toBeNull();
  });

  test("a regimen with no verified estimate says so and shows no number", async () => {
    api.getTreatmentComparison.mockResolvedValue({ ...diabetes, guidelineId: "hypertension", measure: "bp", items: [dual], baseline: { systolic: 170, diastolic: 100, unit: "mmHg", date: "2026-11-19T00:00:00Z", label: "blood pressure", ageDays: 5, stale: false, staleNote: null } });
    render(<TreatmentComparison patientId="5" conditionId="hypertension" />);
    await open();
    const card = await screen.findByRole("article", { name: /Two-drug start/ });
    expect(within(card).getByText(/No verified estimate/)).toBeInTheDocument();
    expect(within(card).getByText(/could be verified/)).toBeInTheDocument();
    expect(within(card).queryByText(/mmHg/)).toBeNull();
  });

  test("a missing starting value is named and no projection is shown", async () => {
    api.getTreatmentComparison.mockResolvedValue({
      ...diabetes,
      baseline: null,
      missing: [{ name: "hba1c", label: "HbA1c", where: "Add an HbA1c lab result" }],
      items: [{ ...sglt2, projected: null, goal: { status: "unknown", text: "No HbA1c on record, so no projection." } }],
    });
    render(<TreatmentComparison patientId="5" conditionId="type2-diabetes" />);
    await open();
    expect(await screen.findByText(/Not calculated/i)).toBeInTheDocument();
    expect(screen.getByText(/Add an HbA1c lab result/)).toBeInTheDocument();
    expect(screen.queryByText(/7\.81/)).toBeNull();
    expect(screen.getByText(/−0\.69 points/)).toBeInTheDocument();
  });

  test("an old starting value is flagged", async () => {
    api.getTreatmentComparison.mockResolvedValue({ ...diabetes, baseline: { ...diabetes.baseline, ageDays: 400, stale: true, staleNote: "The HbA1c is 400 days old: check it with a fresh one." } });
    render(<TreatmentComparison patientId="5" conditionId="type2-diabetes" />);
    await open();
    expect(await screen.findByText(/400 days old/)).toBeInTheDocument();
  });

  test("sources are listed with a link and what was and was not checked", async () => {
    api.getTreatmentComparison.mockResolvedValue(diabetes);
    render(<TreatmentComparison patientId="5" conditionId="type2-diabetes" />);
    await open();
    const card = await screen.findByRole("article", { name: /SGLT2 inhibitor/ });
    fireEvent.click(within(card).getByText(/Where this number comes from/i));
    expect(within(card).getByRole("link", { name: /Mearns et al/ })).toHaveAttribute("href", "https://pmc.ncbi.nlm.nih.gov/articles/PMC4412636");
    expect(within(card).getByText(/summarising tool/)).toBeInTheDocument();
    expect(within(card).getByText(/Adults already on metformin/)).toBeInTheDocument();
  });

  test("an event estimate is labelled relative", async () => {
    api.getTreatmentComparison.mockResolvedValue({
      ...diabetes,
      guidelineId: "hypertension",
      measure: "bp",
      baseline: { systolic: 150, diastolic: 95, unit: "mmHg", date: "2026-11-19T00:00:00Z", label: "blood pressure", ageDays: 5, stale: false, staleNote: null },
      items: [{ ...sglt2, regimenId: "ccb", label: "Calcium channel blocker", expectedChange: { systolic: -9.1, diastolic: -5.5, unit: "mmHg" }, projected: { systolic: 140.9, diastolic: 89.5 }, eventReduction: { low: 0.158, high: null, outcome: "major cardiovascular events", what: "relative reduction in major cardiovascular events", basis: "0.91 per 5 mmHg lower systolic pressure", source: "BPLTTC" } }],
    });
    render(<TreatmentComparison patientId="5" conditionId="hypertension" />);
    await open();
    expect(await screen.findByText(/about 16% fewer major cardiovascular events \(relative, from trials\)/)).toBeInTheDocument();
  });

  test("a withheld guideline shows the reason and no numbers", async () => {
    api.getTreatmentComparison.mockResolvedValue({ matched: false, withheld: { code: "PREGNANT", guideline: { id: "hypertension", name: "Hypertension" } }, message: "This guideline is not written for pregnancy.", reviewStatus: REVIEW });
    render(<TreatmentComparison patientId="5" conditionId="hypertension" pregnancy="yes" />);
    await open();
    expect(await screen.findByRole("alert")).toHaveTextContent(/not written for pregnancy/);
    expect(api.getTreatmentComparison).toHaveBeenCalledWith("t", "5", { conditionId: "hypertension", isPregnant: true });
  });

  test("a failed request is shown as an error", async () => {
    api.getTreatmentComparison.mockRejectedValue(new Error("Request failed"));
    render(<TreatmentComparison patientId="5" conditionId="type2-diabetes" />);
    await open();
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/Could not compare/));
  });

  test("it can be hidden again", async () => {
    api.getTreatmentComparison.mockResolvedValue(diabetes);
    render(<TreatmentComparison patientId="5" conditionId="type2-diabetes" />);
    await open();
    await screen.findByText(/not a prediction for this patient/i);
    fireEvent.click(screen.getByRole("button", { name: /hide comparison/i }));
    expect(screen.queryByText(/not a prediction for this patient/i)).toBeNull();
  });
});

describe("where it appears", () => {
  const plan = (id) => ({
    matched: true,
    guideline: { id, name: "G", summary: "s", nonDrug: [], monitoring: [], redFlags: [], followUp: { interval: "1 week", note: "" }, sources: [] },
    patientContext: { age: 40, sex: "MALE", currentMedications: [], renal: { crcl: 90 } },
    regimens: [],
    reviewStatus: REVIEW,
    disclaimer: "d",
  });

  test.each(["type2-diabetes", "hypertension", "dyslipidaemia"])("offered under the %s plan", (id) => {
    render(<TreatmentPlanWithAi patientId="5" selection={{ conditionId: id }} plan={plan(id)} />);
    expect(screen.getByRole("button", { name: /compare expected effect/i })).toBeInTheDocument();
  });

  test("not offered for a guideline with no verified effect data", () => {
    render(<TreatmentPlanWithAi patientId="5" selection={{ conditionId: "asthma" }} plan={plan("asthma")} />);
    expect(screen.queryByRole("button", { name: /compare expected effect/i })).toBeNull();
  });

  test("not offered for an AI-suggested plan", () => {
    render(<TreatmentPlanWithAi patientId="5" selection={{ diagnosis: "x" }} plan={{ ...plan("hypertension"), aiGenerated: true }} />);
    expect(screen.queryByRole("button", { name: /compare expected effect/i })).toBeNull();
  });
});

describe("review fixes", () => {
  test("goal labels describe the average and never predict the patient", () => {
    expect(Object.keys(GOAL_STATUS).sort()).toEqual(["misses", "not_assessed", "reaches", "straddles", "unknown"]);
    expect(GOAL_STATUS.reaches.label).toBe("Average reaches goal");
    expect(GOAL_STATUS.straddles.label).toBe("Average close to goal");
    expect(GOAL_STATUS.misses.label).toBe("Average does not reach goal");
    Object.values(GOAL_STATUS).forEach((g) => expect(g.label).not.toMatch(/likely|probably/i));
  });

  test("LDL rows are labelled as the guideline's band, not as a trial result", () => {
    expect(measureLabels("ldl").change).toMatch(/guideline.s intensity band/i);
    expect(measureLabels("ldl").projected).toMatch(/if the band held/i);
    expect(measureLabels("hba1c").change).toBe("Average change in trials");
    expect(measureLabels("hba1c").projected).toBe("If the average held for this patient");
  });

  test("the standing assumption is visible without opening anything", async () => {
    api.getTreatmentComparison.mockResolvedValue(diabetes);
    render(<TreatmentComparison patientId="5" conditionId="type2-diabetes" />);
    await open();
    expect(await screen.findByText(/level without these drugs/i)).toBeInTheDocument();
  });

  test("a blocked regimen is marked on the card, shows no goal chip or event estimate, and sits last", async () => {
    const blockedWithBenefit = { ...metformin, eventReduction: { low: 0.1, high: null, outcome: "major cardiovascular events" } };
    api.getTreatmentComparison.mockResolvedValue({ ...diabetes, items: [blockedWithBenefit, sglt2] });
    render(<TreatmentComparison patientId="5" conditionId="type2-diabetes" />);
    await open();
    const cards = await screen.findAllByRole("article");
    expect(cards.map((c) => c.getAttribute("aria-label"))).toEqual(["SGLT2 inhibitor (add-on)", "Metformin"]);
    const blocked = cards[1];
    expect(blocked.className).toMatch(/border-rose/);
    expect(within(blocked).getByText(/blocked for this patient/i)).toBeInTheDocument();
    expect(within(blocked).queryByText(/fewer major cardiovascular events/)).toBeNull();
    expect(within(blocked).queryByText(/Average (reaches|does not reach)/)).toBeNull();
    expect(cards[0].className).not.toMatch(/border-rose/);
  });

  test("cards with the same safety status keep the guideline's order", async () => {
    const a = { ...sglt2, regimenId: "a", label: "Alpha", safety: { status: "clear", flags: [] } };
    const b = { ...sglt2, regimenId: "b", label: "Bravo", safety: { status: "caution", flags: [] } };
    const c = { ...sglt2, regimenId: "c", label: "Charlie", safety: { status: "clear", flags: [] } };
    api.getTreatmentComparison.mockResolvedValue({ ...diabetes, items: [b, a, c] });
    render(<TreatmentComparison patientId="5" conditionId="type2-diabetes" />);
    await open();
    const cards = await screen.findAllByRole("article");
    expect(cards.map((x) => x.getAttribute("aria-label"))).toEqual(["Alpha", "Charlie", "Bravo"]);
  });

  test("a regimen's notes (for example 'already takes') are shown on the card", async () => {
    api.getTreatmentComparison.mockResolvedValue({ ...diabetes, items: [{ ...sglt2, projected: null, goal: { status: "unknown", text: "x" }, notes: ["The patient already takes Empagliflozin: the average change is for starting it, so no projection is shown."] }] });
    render(<TreatmentComparison patientId="5" conditionId="type2-diabetes" />);
    await open();
    const card = await screen.findByRole("article", { name: /SGLT2/ });
    expect(within(card).getByText(/already takes Empagliflozin/)).toBeInTheDocument();
    expect(within(card).getByText(/No projection/)).toBeInTheDocument();
  });

  test("loading is announced and the toggle points at the panel it controls", async () => {
    let resolve;
    api.getTreatmentComparison.mockReturnValue(new Promise((r) => (resolve = r)));
    render(<TreatmentComparison patientId="5" conditionId="type2-diabetes" />);
    await open();
    expect(screen.getByRole("status")).toHaveTextContent(/Reading this patient/);
    const toggle = screen.getByRole("button", { name: /hide comparison/i });
    expect(document.getElementById(toggle.getAttribute("aria-controls"))).not.toBeNull();
    resolve(diabetes);
    await screen.findByText(/not a prediction for this patient/i);
  });

  test("two flags with the same message do not break the card", async () => {
    const twice = { ...metformin, safety: { status: "caution", flags: [{ severity: "warning", message: "Same" }, { severity: "warning", message: "Same" }] } };
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    api.getTreatmentComparison.mockResolvedValue({ ...diabetes, items: [twice] });
    render(<TreatmentComparison patientId="5" conditionId="type2-diabetes" />);
    await open();
    await screen.findByRole("article", { name: /Metformin/ });
    expect(spy.mock.calls.flat().join(" ")).not.toMatch(/same key/i);
    spy.mockRestore();
  });
});
