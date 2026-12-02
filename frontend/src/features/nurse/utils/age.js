// Whole years since the date of birth, or null when the date is not a date.
export function ageInYears(dateOfBirth, now = new Date()) {
  const born = new Date(dateOfBirth);
  if (Number.isNaN(born.getTime())) return null;
  let age = now.getFullYear() - born.getFullYear();
  const birthdayPassed = now.getMonth() > born.getMonth() || (now.getMonth() === born.getMonth() && now.getDate() >= born.getDate());
  if (!birthdayPassed) age -= 1;
  return age;
}
