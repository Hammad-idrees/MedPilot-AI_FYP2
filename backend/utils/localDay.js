// Calendar days in the hospital's time zone. Follow-up due dates are calendar dates, stored as midnight UTC of that
// date, so "today" has to be the local calendar date expressed the same way. With APP_UTC_OFFSET_MINUTES=300
// (Pakistan) a task due on the 5th turns overdue at local midnight, not at 05:00 on the 6th.
const MIN_OFFSET_MINUTES = -12 * 60;
const MAX_OFFSET_MINUTES = 14 * 60;
const MINUTE_MS = 60 * 1000;

function configuredOffsetMinutes(env = process.env) {
  const raw = env.APP_UTC_OFFSET_MINUTES;
  if (typeof raw !== "string" || !/^-?\d+$/.test(raw.trim())) return 0;
  const minutes = Number(raw);
  return minutes >= MIN_OFFSET_MINUTES && minutes <= MAX_OFFSET_MINUTES ? minutes : 0;
}

// The local calendar date of `now`, as midnight UTC of that date.
function localToday(now = new Date(), offsetMinutes = configuredOffsetMinutes()) {
  const shifted = new Date(now.getTime() + offsetMinutes * MINUTE_MS);
  shifted.setUTCHours(0, 0, 0, 0);
  return shifted;
}

// A stored calendar date (already midnight UTC) is compared as it is, never shifted.
function calendarDay(date) {
  const day = new Date(date);
  day.setUTCHours(0, 0, 0, 0);
  return day;
}

module.exports = { configuredOffsetMinutes, localToday, calendarDay };
