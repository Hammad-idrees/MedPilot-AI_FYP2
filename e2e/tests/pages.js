// The main page of every role, used by the responsive and accessibility specs.
const PAGES = [
  { role: "doctor", path: "/dashboard/doctor", name: "doctor home" },
  { role: "doctor", path: "/doctor/alerts", name: "alerts" },
  { role: "doctor", path: "/doctor/medication-safety", name: "medication safety" },
  { role: "doctor", path: "/doctor/predictive-analytics", name: "risk analytics" },
  { role: "doctor", path: "/doctor/xray-analysis", name: "X-ray" },
  { role: "doctor", path: "/doctor/patient-profile", name: "patient profile" },
  { role: "receptionist", path: "/dashboard/receptionist", name: "receptionist home" },
  { role: "receptionist", path: "/receptionist/patients/create", name: "register patient" },
  { role: "receptionist", path: "/receptionist/patients/assign", name: "assign patient" },
  { role: "receptionist", path: "/receptionist/ocr", name: "report OCR" },
  { role: "admin", path: "/dashboard/admin", name: "admin home" },
  { role: "admin", path: "/admin/users/create", name: "create users" },
  { role: "labadmin", path: "/admin/audit-log", name: "audit log" },
  { role: "researcher", path: "/research/dataset", name: "research dataset" },
  { role: "student", path: "/demo/patients", name: "demo patients" },
];

module.exports = { PAGES };
