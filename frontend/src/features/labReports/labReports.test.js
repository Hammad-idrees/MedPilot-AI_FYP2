import { describe, expect, test } from "vitest";
import { describeClinicalOutcome } from "./utils/clinicalOutcome";

describe("describeClinicalOutcome", () => {
  test("returns null when the server sent nothing", () => {
    expect(describeClinicalOutcome(undefined)).toBeNull();
    expect(describeClinicalOutcome(null)).toBeNull();
  });

  test("says how many results reached the clinical record", () => {
    const outcome = describeClinicalOutcome({ saved: 3, skipped: [], reportId: 9, alerts: { critical: 0, failed: 0, awaitingDoctor: 0 } });
    expect(outcome.tone).toBe("ok");
    expect(outcome.headline).toBe("3 results added to the clinical record.");
    expect(outcome.notes).toEqual([]);
  });

  test("uses the singular for one result", () => {
    expect(describeClinicalOutcome({ saved: 1, skipped: [], reportId: 1, alerts: null }).headline).toBe(
      "1 result added to the clinical record.",
    );
  });

  test("warns when rows were left out and lists why", () => {
    const outcome = describeClinicalOutcome({
      saved: 2,
      skipped: [{ testName: "Vitamin D", reason: "not tracked in the clinical record" }],
      reportId: 4,
      alerts: null,
    });
    expect(outcome.tone).toBe("warn");
    expect(outcome.skipped).toEqual([{ testName: "Vitamin D", reason: "not tracked in the clinical record" }]);
  });

  test("explains that nothing was saved clinically, so no alerts or risk scoring will use it", () => {
    const outcome = describeClinicalOutcome({
      saved: 0,
      skipped: [{ testName: "Vitamin D", reason: "not tracked in the clinical record" }],
      reportId: null,
      alerts: null,
    });
    expect(outcome.tone).toBe("info");
    expect(outcome.headline).toMatch(/none of these results/i);
  });

  test("a report date that could not be read means nothing was saved, and says what to do", () => {
    const outcome = describeClinicalOutcome({
      saved: 0,
      skipped: [],
      reportId: null,
      alerts: null,
      dateProblem: "unreadable",
      labDate: "12 Foo 2024",
    });
    expect(outcome.tone).toBe("warn");
    expect(outcome.headline).toMatch(/not saved/i);
    expect(outcome.headline).toContain("12 Foo 2024");
    expect(outcome.headline).toMatch(/correct the date|enter the date/i);
  });

  test("a report with no printed date says the date was assumed to be today", () => {
    const outcome = describeClinicalOutcome({ saved: 2, skipped: [], reportId: 5, alerts: null, dateAssumed: true });
    expect(outcome.tone).toBe("warn");
    expect(outcome.notes.join(" ")).toMatch(/no date.*today/i);
  });

  test("reports critical values and who was told", () => {
    const outcome = describeClinicalOutcome({ saved: 1, skipped: [], reportId: 2, alerts: { critical: 2, failed: 0, awaitingDoctor: 0 } });
    expect(outcome.notes).toEqual(["2 critical values raised an alert for the doctor."]);
  });

  test("flags a critical value nobody was notified about", () => {
    const failed = describeClinicalOutcome({ saved: 1, skipped: [], reportId: 2, alerts: { critical: 1, failed: 1, awaitingDoctor: 0 } });
    expect(failed.tone).toBe("warn");
    expect(failed.notes.join(" ")).toMatch(/could not be created.*tell the doctor/i);

    const waiting = describeClinicalOutcome({ saved: 1, skipped: [], reportId: 2, alerts: { critical: 1, failed: 0, awaitingDoctor: 1 } });
    expect(waiting.tone).toBe("warn");
    expect(waiting.notes.join(" ")).toMatch(/no assigned doctor/i);
  });
});
