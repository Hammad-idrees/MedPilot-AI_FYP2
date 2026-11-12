// What a safety check could not look at, from its summary: unknown drugs, unknown current medicines, drugs whose dose had no
// range to be compared with, and drugs no interaction rule covers. Null when everything was checked.
// (The server computes the same thing and enforces the acknowledgement; this only decides what to show.)
export function uncheckedItems(summary) {
  const list = (value) => (Array.isArray(value) ? value : []);
  const items = {
    unrecognised: list(summary?.unrecognised),
    unrecognisedExisting: list(summary?.unrecognisedExisting),
    doseUnchecked: list(summary?.doseUnchecked),
    interactionUnchecked: list(summary?.interactionUnchecked),
  };
  return Object.values(items).some((entries) => entries.length > 0) ? items : null;
}
