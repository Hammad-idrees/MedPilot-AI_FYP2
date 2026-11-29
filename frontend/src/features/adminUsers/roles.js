// The account roles the system administrator manages (the system administrator account itself is not editable here).
export const MANAGED_ROLES = [
  { value: "DOCTOR", label: "Doctor" },
  { value: "RECEPTIONIST", label: "Receptionist" },
  { value: "LAB_ADMIN", label: "Lab admin" },
  { value: "RESEARCHER", label: "Researcher" },
  { value: "STUDENT", label: "Student" },
  { value: "NURSE", label: "Nurse" },
];

const LABELS = Object.fromEntries(MANAGED_ROLES.map((r) => [r.value, r.label]));

// "LAB_ADMIN" -> "Lab admin"; anything unexpected is shown as received rather than hidden.
export const roleLabel = (role) => LABELS[role] ?? String(role ?? "");
