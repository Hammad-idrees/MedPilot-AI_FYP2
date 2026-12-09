import { describe, expect, test } from "vitest";
import { buildBriefing, forModel } from "./tools/briefing";

const NOW = Date.parse("2026-12-09T00:00:00Z");
const vital = (over = {}) => ({ recordedAt: "2026-12-08T00:00:00Z", systolicBp: 120, diastolicBp: 80, ...over });

describe("buildBriefing", () => {
  test("an empty record says what is not recorded, and raises nothing", () => {
    const b = buildBriefing({ overview: { vitals: [], labReports: [], visits: [] }, now: NOW });
    expect(b.counts.critical + b.counts.warning).toBe(0);
    expect(b.items.map((i) => i.text)).toEqual(expect.arrayContaining(["No vital signs are recorded.", "No lab reports are recorded."]));
    expect(b.lastVisit).toBeNull();
  });

  test("a dangerous reading is critical and ranked first", () => {
    const b = buildBriefing({ overview: { vitals: [vital({ systolicBp: 190, diastolicBp: 110, temperatureC: 38.6 })], labReports: [{ reportDate: "2026-12-01" }] }, now: NOW });
    expect(b.items[0].level).toBe("critical");
    expect(b.items.some((i) => i.text.includes("38.6"))).toBe(true);
  });

  test("a blood pressure jump since the last reading is reported", () => {
    const b = buildBriefing({ overview: { vitals: [vital({ systolicBp: 150 }), vital({ systolicBp: 120, recordedAt: "2026-11-01T00:00:00Z" })] }, now: NOW });
    expect(b.items.some((i) => /rose from 120 to 150/.test(i.text))).toBe(true);
  });

  test("lab patterns, old patterns and stale results are handled", () => {
    const interpretation = {
      patterns: [
        { title: "Kidney function is falling", urgency: "urgent", onlyOlderResults: false },
        { title: "Old anaemia", urgency: "soon", onlyOlderResults: true },
      ],
      otherAbnormal: [{ testName: "Potassium", value: 6.1, unit: "mmol/L", flag: "HIGH", stale: false }, { testName: "Old", value: 1, unit: "", stale: true }],
      reviewStatus: { reviewed: false },
      abnormalCount: 2,
    };
    const b = buildBriefing({ overview: { vitals: [vital()], labReports: [{ reportDate: "2026-12-01" }] }, interpretation, now: NOW });
    const text = b.items.map((i) => i.text).join(" | ");
    expect(text).toMatch(/Kidney function is falling \(urgent\)/);
    expect(text).toMatch(/Potassium is high: 6.1 mmol\/L/);
    expect(text).not.toMatch(/Old anaemia|Old\b/);
    expect(text).toMatch(/not been reviewed/);
  });

  test("alerts, overdue follow-ups and the priority reasons appear; ranking is most serious first", () => {
    const b = buildBriefing({
      overview: { vitals: [vital()], labReports: [{ reportDate: "2026-12-01" }] },
      alerts: [{ severity: "WARNING", message: "w" }, { severity: "CRITICAL", message: "c" }],
      followUps: [{ overdue: true, dueDate: "2026-11-30" }, { overdue: false }],
      triage: { components: [{ label: "Rising blood pressure", points: 3 }, { label: "Unused", points: 0 }] },
      now: NOW,
    });
    expect(b.items.map((i) => i.level)).toEqual([...b.items.map((i) => i.level)].sort((a, c) => ["critical", "warning", "info"].indexOf(a) - ["critical", "warning", "info"].indexOf(c)));
    expect(b.items.filter((i) => i.source === "follow-ups")).toHaveLength(1);
    expect(b.items.some((i) => /Rising blood pressure/.test(i.text))).toBe(true);
    expect(b.items.some((i) => /Unused/.test(i.text))).toBe(false);
  });
});

describe("forModel", () => {
  test("alert text (which can name the patient) never reaches the model", () => {
    const b = buildBriefing({ overview: { vitals: [vital()], labReports: [{ reportDate: "2026-12-01" }] }, alerts: [{ severity: "CRITICAL", message: "Ahmed Khan potassium critical" }], now: NOW });
    const sent = JSON.stringify(forModel(b));
    expect(sent).not.toMatch(/Ahmed|Khan/);
    expect(sent).toMatch(/open critical alert/);
    expect(b.items.some((i) => /Ahmed Khan/.test(i.text))).toBe(true); // still on the card
  });

  test("at most eight items are sent", () => {
    const alerts = Array.from({ length: 12 }, () => ({ severity: "INFO", message: "m" }));
    expect(forModel(buildBriefing({ overview: { vitals: [vital()], labReports: [{ reportDate: "2026-12-01" }] }, alerts, now: NOW })).items).toHaveLength(8);
  });
});
