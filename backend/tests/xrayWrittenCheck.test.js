const { cleanWrittenResult } = require("../services/xrayWrittenCheck");

const PNG = "data:image/png;base64,iVBORw0KGgo=";
const JPEG = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";

describe("cleanWrittenResult (the MedGemma answer is untrusted)", () => {
  test("keeps well-formed findings, heat map and percentage scores", () => {
    const out = cleanWrittenResult({ findings: "Right lower zone opacity.", heatmap: PNG, pathology_scores: { Pneumonia: 80, "Lung Opacity": 12.5 } });
    expect(out).toEqual({ findings: "Right lower zone opacity.", heatmap: PNG, pathology_scores: { Pneumonia: 80, "Lung Opacity": 12.5 }, warnings: [] });
  });

  test("accepts a JPEG data URL for the heat map", () => {
    expect(cleanWrittenResult({ findings: "x", heatmap: JPEG }).heatmap).toBe(JPEG);
  });

  test.each([
    ["a javascript: URL", "javascript:alert(1)"],
    ["an http URL", "http://evil.test/a.png"],
    ["an svg data URL", "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4="],
    ["a data URL with markup inside", 'data:image/png;base64,AAAA"onerror="x'],
    ["a non-string", { url: PNG }],
    ["an oversized image", `data:image/png;base64,${"A".repeat(6_000_001)}`],
  ])("drops the heat map when it is %s, keeps the findings, and warns", (_label, heatmap) => {
    const out = cleanWrittenResult({ findings: "Clear lungs.", heatmap });
    expect(out.findings).toBe("Clear lungs.");
    expect(out.heatmap).toBeUndefined();
    expect(out.warnings).toHaveLength(1);
  });

  test.each([
    ["an array", [1, 2]],
    ["a score above 100", { Pneumonia: 140 }],
    ["a negative score", { Pneumonia: -1 }],
    ["a string score", { Pneumonia: "80" }],
    ["a non-finite score", { Pneumonia: Infinity }],
    ["a name with markup", { "<img src=x onerror=alert(1)>": 5 }],
    ["an empty object", {}],
    ["too many scores", Object.fromEntries(Array.from({ length: 41 }, (_, i) => [`Finding ${String.fromCharCode(65 + (i % 26))}${"a".repeat(Math.floor(i / 26))}`, 1]))],
  ])("drops the scores when they are %s, keeps the findings, and warns", (_label, scores) => {
    const out = cleanWrittenResult({ findings: "Clear lungs.", pathology_scores: scores });
    expect(out.findings).toBe("Clear lungs.");
    expect(out.pathology_scores).toBeUndefined();
    expect(out.warnings).toHaveLength(1);
  });

  test("an absent heat map or scores is not a warning", () => {
    expect(cleanWrittenResult({ findings: "x" }).warnings).toEqual([]);
  });

  test("findings are text only and bounded", () => {
    expect(cleanWrittenResult({ findings: 42 }).findings).toBe("42");
    expect(cleanWrittenResult({ findings: "a".repeat(30_000) }).findings).toHaveLength(20_000);
  });
});
