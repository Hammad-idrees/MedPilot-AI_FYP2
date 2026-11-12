import { afterEach, describe, expect, test, vi } from "vitest";
import { inDaysLocalIso, todayLocalIso, toLocalIso } from "./dates";

describe("local calendar dates", () => {
  afterEach(() => vi.unstubAllEnvs());

  test("formats the local year, month and day with padding", () => {
    expect(toLocalIso(new Date(2026, 0, 5))).toBe("2026-01-05");
    expect(toLocalIso(new Date(2026, 11, 31))).toBe("2026-12-31");
  });

  test("today is the local date even late in the evening or just after midnight", () => {
    expect(todayLocalIso(new Date(2026, 9, 5, 23, 59))).toBe("2026-10-05");
    expect(todayLocalIso(new Date(2026, 9, 6, 0, 30))).toBe("2026-10-06");
  });

  test("adds whole days across month and year ends", () => {
    expect(inDaysLocalIso(7, new Date(2026, 9, 5, 14))).toBe("2026-10-12");
    expect(inDaysLocalIso(1, new Date(2026, 11, 31, 23, 30))).toBe("2027-01-01");
    expect(inDaysLocalIso(30, new Date(2026, 1, 1))).toBe("2026-03-03");
  });

  test("zero days is today and negative days go back", () => {
    const now = new Date(2026, 9, 5, 9);
    expect(inDaysLocalIso(0, now)).toBe("2026-10-05");
    expect(inDaysLocalIso(-5, now)).toBe("2026-09-30");
  });

  test("the time of day never changes the result", () => {
    expect(inDaysLocalIso(3, new Date(2026, 9, 5, 0, 1))).toBe(inDaysLocalIso(3, new Date(2026, 9, 5, 23, 59)));
  });
});
