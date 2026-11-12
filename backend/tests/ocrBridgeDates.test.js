const { parseReportDate, readReportDate, toClinicalResults } = require("../utils/ocrLabMapping");

const fallback = new Date("2026-10-02T00:00:00Z");
const day = (date) => date.toISOString().slice(0, 10);

describe("report dates the OCR service really returns", () => {
  test.each([
    ["12-Jan-2024", "2024-01-12"],
    ["12 Jan 2024", "2024-01-12"],
    ["12 January 2024", "2024-01-12"],
    ["12-JAN-2024", "2024-01-12"],
    ["Jan 12, 2024", "2024-01-12"],
    ["January 12, 2024", "2024-01-12"],
    ["12/03/24", "2024-03-12"],
    ["12-03-24", "2024-03-12"],
    ["12/03/2024", "2024-03-12"],
    ["2024/03/12", "2024-03-12"],
    ["12 Sept 2023", "2023-09-12"],
  ])("%s is read as %s", (input, expected) => {
    expect(day(parseReportDate(input, fallback))).toBe(expected);
    expect(readReportDate(input)).toEqual({ status: "read", date: expect.any(Date) });
  });

  test("a two-digit year is read as the nearest year not in the future", () => {
    expect(day(parseReportDate("01/01/99", fallback))).toBe("1999-01-01");
    expect(day(parseReportDate("01/01/26", fallback))).toBe("2026-01-01");
  });

  test("a date that is present but cannot be read is 'unreadable', never today's date", () => {
    for (const text of ["last tuesday", "31/02/2026", "2026-13-40", "12 Foo 2024", "01/01/2999"]) {
      expect(readReportDate(text)).toEqual({ status: "unreadable", date: null });
    }
  });

  test("no date at all is 'missing'", () => {
    for (const text of ["", "   ", null, undefined]) {
      expect(readReportDate(text)).toEqual({ status: "missing", date: null });
    }
  });

  test("parseReportDate keeps its old contract: it falls back for anything it cannot read", () => {
    expect(parseReportDate("last tuesday", fallback)).toBe(fallback);
    expect(parseReportDate("", fallback)).toBe(fallback);
  });
});

describe("a value that is only a bound is not saved as an exact result", () => {
  const row = (over = {}) => ({ testCode: "GLU_R", testName: "Glucose", numericValue: 500, unit: "mg/dL", ...over });

  test.each([">", "<", ">=", "<="])("a '%s' row is left out with a reason", (qualifier) => {
    const { results, skipped } = toClinicalResults([row({ qualifier })]);
    expect(results).toEqual([]);
    expect(skipped).toEqual([{ testName: "Glucose", reason: expect.stringMatching(/bound|exact/i) }]);
  });

  test("a row without a qualifier is saved as before", () => {
    expect(toClinicalResults([row({ qualifier: null })]).results).toHaveLength(1);
    expect(toClinicalResults([row()]).results).toHaveLength(1);
  });
});
