const { buildAuditEntry } = require("../utils/auditEntry");

const base = {
  method: "GET",
  originalUrl: "/api/patients/7?cnic=35202-1111111-1",
  routePath: "/:id",
  status: 200,
  user: { id: 3, role: "RECEPTIONIST" },
  ip: "10.0.0.1",
  userAgent: "jest",
};

describe("buildAuditEntry", () => {
  test("records a patient read with the route pattern and ids only", () => {
    const entry = buildAuditEntry(base);
    expect(entry).toMatchObject({
      userId: 3,
      userRole: "RECEPTIONIST",
      action: "READ",
      route: "/api/patients/:id",
      entity: "patients",
      entityId: 7,
      patientId: 7,
      statusCode: 200,
    });
  });

  test("marks non-GET requests as WRITE", () => {
    expect(buildAuditEntry({ ...base, method: "PUT" }).action).toBe("WRITE");
    expect(buildAuditEntry({ ...base, method: "DELETE" }).action).toBe("WRITE");
  });

  test("marks 401 and 403 responses as DENIED", () => {
    expect(buildAuditEntry({ ...base, status: 403 }).action).toBe("DENIED");
    expect(buildAuditEntry({ ...base, status: 401, user: undefined }).userId).toBeNull();
  });

  test("takes the patient from :patientId or from the body", () => {
    const fromParams = buildAuditEntry({
      ...base,
      originalUrl: "/api/clinical-data/patient/12/labs",
      routePath: "/patient/:patientId/labs",
    });
    expect(fromParams.patientId).toBe(12);
    expect(fromParams.entityId).toBeNull();

    const fromBody = buildAuditEntry({
      ...base,
      method: "POST",
      originalUrl: "/api/clinical-data/vitals",
      routePath: "/vitals",
      body: { patientId: 9, systolicBp: 120 },
    });
    expect(fromBody.patientId).toBe(9);
  });

  test("does not treat :id on non-patient routes as a patient", () => {
    const entry = buildAuditEntry({
      ...base,
      originalUrl: "/api/medication-safety/prescriptions/5/pdf",
      routePath: "/prescriptions/:id/pdf",
    });
    expect(entry.patientId).toBeNull();
    expect(entry.entityId).toBe(5);
    expect(entry.entity).toBe("medication-safety");
  });

  test("classifies logins and honours an explicit override", () => {
    const login = { ...base, method: "POST", originalUrl: "/api/auth/login", routePath: "/login", user: undefined };
    expect(buildAuditEntry({ ...login, status: 200 }).action).toBe("LOGIN_SUCCESS");
    expect(buildAuditEntry({ ...login, status: 401 }).action).toBe("LOGIN_FAILED");
    expect(buildAuditEntry({ ...login, status: 401, override: "LOGIN_LOCKED" }).action).toBe("LOGIN_LOCKED");
  });

  test("never stores the body, query or values", () => {
    const entry = buildAuditEntry({ ...base, method: "POST", body: { cnic: "35202-1111111-1", patientId: 1 } });
    expect(JSON.stringify(entry)).not.toContain("35202");
  });

  test("records a denial from a router-level guard (no route matched) with ids masked", () => {
    const entry = buildAuditEntry({
      ...base,
      originalUrl: "/api/patient-records/patient/5?x=secret",
      routePath: undefined,
      status: 403,
    });
    expect(entry).toMatchObject({ action: "DENIED", route: "/api/patient-records/patient/:id", statusCode: 403 });
    expect(JSON.stringify(entry)).not.toContain("secret");
  });

  test("ids beyond the database integer range are dropped instead of failing the insert", () => {
    const entry = buildAuditEntry({ ...base, originalUrl: "/api/patients/99999999999", routePath: "/:id" });
    expect(entry.entityId).toBeNull();
    expect(entry.patientId).toBeNull();
  });

  test("skips unmatched routes and the health check", () => {
    expect(buildAuditEntry({ ...base, routePath: undefined })).toBeNull();
    expect(buildAuditEntry({ ...base, originalUrl: "/api/health", routePath: "/api/health" })).toBeNull();
  });

  test("rebuilds the route for a router root and strips the query string", () => {
    const entry = buildAuditEntry({ ...base, originalUrl: "/api/patients?q=secret", routePath: "/" });
    expect(entry.route).toBe("/api/patients");
    expect(entry.entityId).toBeNull();
    expect(JSON.stringify(entry)).not.toContain("secret");
  });

  test("truncates a hostile user agent", () => {
    expect(buildAuditEntry({ ...base, userAgent: "x".repeat(1000) }).userAgent).toHaveLength(255);
  });
});
