import { describe, expect, test } from "vitest";
import { adjustmentExamples, buildChange, describeChanges, draftFromSettings } from "./settingsDraft";

const settings = (over = {}) => ({
  version: 2,
  bands: { diabetes: { mediumFrom: 0.3, highFrom: 0.6 }, heart: { mediumFrom: 0.3, highFrom: 0.6 }, kidney: { mediumFrom: 0.25, highFrom: 0.55 } },
  careGapIntervals: { "hba1c-monitoring": 120 },
  followUpWindowDays: 90,
  ...over,
});
const rules = [{ ruleId: "hba1c-monitoring" }, { ruleId: "uacr-annual" }];

describe("draftFromSettings", () => {
  test("shows bands as whole percents and leaves default intervals empty", () => {
    const draft = draftFromSettings(settings(), rules);
    expect(draft.bands.kidney).toEqual({ mediumFrom: "25", highFrom: "55" });
    expect(draft.intervals).toEqual({ "hba1c-monitoring": "120", "uacr-annual": "" });
    expect(draft.followUpWindowDays).toBe("90");
    expect(draft.reason).toBe("");
  });
});

describe("buildChange", () => {
  const base = () => draftFromSettings(settings(), rules);

  test("an untouched form is no change", () => {
    expect(buildChange(settings(), base())).toEqual({ change: null, problems: [] });
  });

  test("sends only what differs, as fractions", () => {
    const draft = base();
    draft.bands.diabetes.mediumFrom = "20";
    draft.intervals["uacr-annual"] = "300";
    draft.followUpWindowDays = "120";
    expect(buildChange(settings(), draft).change).toEqual({
      bands: { diabetes: { mediumFrom: 0.2 } },
      careGapIntervals: { "uacr-annual": 300 },
      followUpWindowDays: 120,
    });
  });

  test("clearing an interval that was overridden sends null; clearing a default one sends nothing", () => {
    const draft = base();
    draft.intervals["hba1c-monitoring"] = "";
    expect(buildChange(settings(), draft).change).toEqual({ careGapIntervals: { "hba1c-monitoring": null } });
    const untouched = base();
    untouched.intervals["uacr-annual"] = "  ";
    expect(buildChange(settings(), untouched).change).toBeNull();
  });

  test.each([["abc"], ["2.5"], ["-3"], [""]])("a band entry of %p is refused with a message, not sent", (text) => {
    const draft = base();
    draft.bands.heart.highFrom = text;
    const { change, problems } = buildChange(settings(), draft);
    expect(change).toBeNull();
    expect(problems[0]).toMatch(/Heart disease: enter the high band as a whole percent/);
  });

  test("a bad interval or window is refused", () => {
    const draft = base();
    draft.intervals["uacr-annual"] = "soon";
    draft.followUpWindowDays = "";
    expect(buildChange(settings(), draft).problems).toHaveLength(2);
  });
});

describe("describeChanges", () => {
  test("lists bands, intervals and the window in words", () => {
    const lines = describeChanges(
      { bands: { diabetes: { mediumFrom: 0.3, highFrom: 0.6 } }, careGapIntervals: {}, followUpWindowDays: 90 },
      { bands: { diabetes: { mediumFrom: 0.25, highFrom: 0.6 } }, careGapIntervals: { "hba1c-monitoring": 120 }, followUpWindowDays: 60 },
    );
    expect(lines).toEqual([
      "Type 2 diabetes bands: medium 30% to 25%, high 60% to 60%",
      "hba1c-monitoring: default to 120 days",
      "Follow-up window: 90 to 60 days",
    ]);
  });
});

describe("adjustmentExamples", () => {
  test("shows how typical scores would change", () => {
    const text = adjustmentExamples({ intercept: -1, slope: 1 });
    expect(text).toBe("30% would be shown as 14%; 50% would be shown as 27%; 70% would be shown as 46%");
  });
});
