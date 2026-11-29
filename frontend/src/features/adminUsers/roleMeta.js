// Colours and label for each account role in the admin lists. A role without an entry is shown by its own name in neutral
// colours: falling back to the doctor's entry labelled the system administrator "Doctor".
const ROLE_META = {
  DOCTOR: {
    grad: "from-[#1E40AF] to-[#2563EB]",
    badge: "bg-blue-50 text-blue-700 ring-blue-100",
    label: "Doctor",
  },
  RECEPTIONIST: {
    grad: "from-[#0369a1] to-[#0EA5E9]",
    badge: "bg-sky-50  text-sky-700  ring-sky-100",
    label: "Receptionist",
  },
  LAB_ADMIN: {
    grad: "from-[#0f766e] to-[#14b8a6]",
    badge: "bg-teal-50 text-teal-700 ring-teal-100",
    label: "Lab admin",
  },
  RESEARCHER: {
    grad: "from-[#6d28d9] to-[#8b5cf6]",
    badge: "bg-violet-50 text-violet-700 ring-violet-100",
    label: "Researcher",
  },
  STUDENT: {
    grad: "from-[#b45309] to-[#f59e0b]",
    badge: "bg-amber-50 text-amber-700 ring-amber-100",
    label: "Student",
  },
  NURSE: {
    grad: "from-[#be185d] to-[#ec4899]",
    badge: "bg-pink-50 text-pink-700 ring-pink-100",
    label: "Nurse",
  },
  SYSTEM_ADMIN: {
    grad: "from-slate-700 to-slate-500",
    badge: "bg-slate-100 text-slate-700 ring-slate-200",
    label: "System admin",
  },
};

const NEUTRAL = { grad: "from-slate-500 to-slate-400", badge: "bg-slate-100 text-slate-700 ring-slate-200" };

export const roleMeta = (role) => ROLE_META[role] ?? { ...NEUTRAL, label: String(role ?? "No role") };
