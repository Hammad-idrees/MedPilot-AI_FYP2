// Who signs in. The demo accounts come from `npm run db:seed-demo`; the system administrator from SYSTEM_ADMIN_* when the API started.
// Passwords are never written in the repo: pass them in the environment (see README.md).
const ROLES = {
  doctor: { email: "doctor@demo.medpilot.local", home: /\/dashboard\/doctor/ },
  receptionist: { email: "receptionist@demo.medpilot.local", home: /\/dashboard\/receptionist/ },
  labadmin: { email: "labadmin@demo.medpilot.local", home: /\/(admin\/audit-log|dashboard\/admin)/ },
  researcher: { email: "researcher@demo.medpilot.local", home: /\/research\/dataset/ },
  student: { email: "student@demo.medpilot.local", home: /\/demo\/patients/ },
  admin: { email: process.env.E2E_ADMIN_EMAIL || "admin@medpilot.local", home: /\/dashboard\/admin/ },
};

function credentialsFor(role) {
  const spec = ROLES[role];
  const password = role === "admin" ? process.env.E2E_ADMIN_PASSWORD : process.env.E2E_DEMO_PASSWORD;
  if (!password) {
    throw new Error(`Set ${role === "admin" ? "E2E_ADMIN_PASSWORD" : "E2E_DEMO_PASSWORD"} (see e2e/README.md) to sign in as ${role}`);
  }
  return { email: spec.email, password };
}

module.exports = { ROLES, credentialsFor };
