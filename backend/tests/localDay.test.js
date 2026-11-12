const { configuredOffsetMinutes, localToday, calendarDay } = require("../utils/localDay");
const { isOverdue } = require("../services/followUpService");

describe("configuredOffsetMinutes", () => {
  test("defaults to UTC", () => {
    expect(configuredOffsetMinutes({})).toBe(0);
  });

  test.each([
    ["300", 300],
    ["-300", -300],
    ["0", 0],
    ["330", 330],
    ["840", 840],
    ["-720", -720],
  ])("reads %s", (value, expected) => {
    expect(configuredOffsetMinutes({ APP_UTC_OFFSET_MINUTES: value })).toBe(expected);
  });

  test.each([["abc"], [""], ["5.5"], ["841"], ["-721"], ["1e3"], ["NaN"]])("ignores %p and stays on UTC", (value) => {
    expect(configuredOffsetMinutes({ APP_UTC_OFFSET_MINUTES: value })).toBe(0);
  });
});

describe("localToday", () => {
  const instant = new Date("2026-10-05T19:30:00Z");

  test("is the UTC calendar day when no offset is set", () => {
    expect(localToday(instant, 0).toISOString()).toBe("2026-10-05T00:00:00.000Z");
  });

  test("moves to the next day once local midnight has passed (UTC+5)", () => {
    expect(localToday(instant, 300).toISOString()).toBe("2026-10-06T00:00:00.000Z");
  });

  test("stays on the same day just before local midnight", () => {
    expect(localToday(new Date("2026-10-05T18:59:00Z"), 300).toISOString()).toBe("2026-10-05T00:00:00.000Z");
    expect(localToday(new Date("2026-10-05T19:00:00Z"), 300).toISOString()).toBe("2026-10-06T00:00:00.000Z");
  });

  test("works for zones behind UTC", () => {
    expect(localToday(new Date("2026-10-05T03:00:00Z"), -300).toISOString()).toBe("2026-10-04T00:00:00.000Z");
  });

  test("uses the configured offset by default", () => {
    const previous = process.env.APP_UTC_OFFSET_MINUTES;
    process.env.APP_UTC_OFFSET_MINUTES = "300";
    try {
      expect(localToday(instant).toISOString()).toBe("2026-10-06T00:00:00.000Z");
    } finally {
      if (previous === undefined) delete process.env.APP_UTC_OFFSET_MINUTES;
      else process.env.APP_UTC_OFFSET_MINUTES = previous;
    }
  });
});

describe("calendarDay", () => {
  test("is the stored date's own calendar day, never shifted by the offset", () => {
    expect(calendarDay(new Date("2026-10-05T00:00:00Z")).toISOString()).toBe("2026-10-05T00:00:00.000Z");
    expect(calendarDay(new Date("2026-10-05T23:59:59Z")).toISOString()).toBe("2026-10-05T00:00:00.000Z");
  });
});

describe("a follow-up becomes overdue at local midnight", () => {
  const followUp = { status: "OPEN", dueDate: new Date("2026-10-05T00:00:00Z") };
  const justAfterLocalMidnight = new Date("2026-10-05T19:30:00Z"); // 00:30 on 6 October in Pakistan

  afterEach(() => {
    delete process.env.APP_UTC_OFFSET_MINUTES;
  });

  test("in UTC it is still the due day", () => {
    expect(isOverdue(followUp, justAfterLocalMidnight)).toBe(false);
  });

  test("in Pakistan it is overdue as soon as the due day has ended there", () => {
    process.env.APP_UTC_OFFSET_MINUTES = "300";
    expect(isOverdue(followUp, justAfterLocalMidnight)).toBe(true);
  });

  test("it is not overdue during the due day itself", () => {
    process.env.APP_UTC_OFFSET_MINUTES = "300";
    expect(isOverdue(followUp, new Date("2026-10-05T10:00:00Z"))).toBe(false);
  });

  test("a finished follow-up is never overdue", () => {
    process.env.APP_UTC_OFFSET_MINUTES = "300";
    expect(isOverdue({ ...followUp, status: "DONE" }, justAfterLocalMidnight)).toBe(false);
  });
});
