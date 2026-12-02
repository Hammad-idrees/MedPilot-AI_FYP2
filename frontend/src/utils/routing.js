export const ROLE_TO_DASHBOARD = {
  SYSTEM_ADMIN: "/dashboard/admin",
  DOCTOR: "/dashboard/doctor",
  RECEPTIONIST: "/dashboard/receptionist",
  LAB_ADMIN: "/admin/audit-log",
  RESEARCHER: "/research/dataset",
  STUDENT: "/demo/patients",
  NURSE: "/dashboard/nurse",
};

export function getDashboardPathForRole(role) {
  return ROLE_TO_DASHBOARD[role] || "/login";
}

