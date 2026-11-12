// Keeps letters of every script (Urdu names are common here) and drops digits and punctuation;
// stripping everything outside a-z made every Urdu name empty or reduced to its Latin fragment.
const normalizeName = (name) =>
  String(name || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean)
    .sort()
    .join(" ");

const digitsOnly = (value) => String(value || "").replace(/\D/g, "");

function editDistance(a, b) {
  if (a === b) return 0;
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const above = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = above;
    }
  }
  return row[b.length];
}

// 1 = identical after normalisation (word order ignored), 0 = nothing in common.
function nameSimilarity(a, b) {
  const x = normalizeName(a);
  const y = normalizeName(b);
  if (!x || !y) return 0;
  return 1 - editDistance(x, y) / Math.max(x.length, y.length);
}

const sameDay = (a, b) =>
  new Date(a).toISOString().slice(0, 10) === new Date(b).toISOString().slice(0, 10);

// Returns why `candidate` might be the same person as `incoming`, or null.
function duplicateReason(incoming, candidate) {
  const similarity = nameSimilarity(incoming.fullName, candidate.fullName);
  const dobMatch = sameDay(incoming.dateOfBirth, candidate.dateOfBirth);
  const incomingPhone = digitsOnly(incoming.phoneNumber);
  const phoneMatch = incomingPhone.length >= 7 && incomingPhone === digitsOnly(candidate.phoneNumber);

  if (dobMatch && similarity >= 0.8) return "Same name and date of birth";
  if (phoneMatch && similarity >= 0.6) return "Same phone number and similar name";
  return null;
}

function findPotentialDuplicates(incoming, candidates) {
  return candidates.flatMap((candidate) => {
    const reason = duplicateReason(incoming, candidate);
    return reason ? [{ ...candidate, reason }] : [];
  });
}

module.exports = { nameSimilarity, duplicateReason, findPotentialDuplicates };
