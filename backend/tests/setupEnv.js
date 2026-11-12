// Runs before every test file. Tests must behave the same on every machine: backend/.env is never read under test
// (utils/loadEnv.js), and the settings below are removed so nothing is inherited from the developer's shell either.
const SETTINGS_THAT_CHANGE_BEHAVIOUR = [
  "APP_UTC_OFFSET_MINUTES",
  "AUDIT_RETENTION_DAYS",
  "DATA_ENCRYPTION_KEYS",
  "BLIND_INDEX_KEY",
  "RISK_ENGINE_URL",
  "RISK_ENGINE_API_KEY",
  "RISK_ASSESS_MIN_INTERVAL_MS",
  "RISK_ASSESS_MAX_STORED",
  "OCR_SERVICE_URL",
  "OCR_SERVICE_API_KEY",
  "OCR_TIMEOUT_MS",
  "NCBI_API_KEY",
  "NCBI_EMAIL",
  "SYSTEM_ADMIN_EMAIL",
  "SYSTEM_ADMIN_PASSWORD",
  "AI_ENGINE_URL",
  "XRAY_AI_URL",
  // never let a test reach the paid Claude API: tests inject a fake client instead
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "ANTHROPIC_BASE_URL",
  "DIAGNOSIS_PROVIDER",
  "DIAGNOSIS_MODEL",
  "DIAGNOSIS_TIMEOUT_MS",
];
for (const name of SETTINGS_THAT_CHANGE_BEHAVIOUR) delete process.env[name];
