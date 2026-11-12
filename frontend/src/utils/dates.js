// Calendar dates for <input type="date"> in the user's own time zone. `toISOString()` is UTC, which is a day behind
// for a few hours after local midnight east of Greenwich (Pakistan, UTC+5) and so offered yesterday as "today".
const pad = (n) => String(n).padStart(2, "0");

export function toLocalIso(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function todayLocalIso(now = new Date()) {
  return toLocalIso(now);
}

// The local calendar date `days` from now. Built from calendar fields, so a daylight-saving change cannot slip it a day.
export function inDaysLocalIso(days, now = new Date()) {
  return toLocalIso(new Date(now.getFullYear(), now.getMonth(), now.getDate() + days));
}
