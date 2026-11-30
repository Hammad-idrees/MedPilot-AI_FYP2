// Runs against a real Postgres. Set TEST_DATABASE_URL (migrated database) to enable.
const TEST_DB = process.env.TEST_DATABASE_URL;
const describeDb = TEST_DB ? describe : describe.skip;

if (TEST_DB && !/test/i.test(new URL(TEST_DB).pathname)) {
  throw new Error("TEST_DATABASE_URL must point at a database whose name contains 'test'");
}

if (TEST_DB) {
  process.env.DATABASE_URL = TEST_DB;
  process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
  process.env.CLIENT_URL = "http://localhost:5173";
}

const { tokenFor } = require("./helpers/session");

const PNG = "data:image/png;base64,iVBORw0KGgo=";
const IMAGE = Buffer.from("not really an image, the services are stubbed");

const heatmapBody = () => ({
  heatmap: PNG,
  pathology_scores: { Pneumonia: 0.62, Effusion: 0.05 },
  top_findings: [{ finding: "Pneumonia", score: 0.62 }],
  target: "Pneumonia",
  model: "stand-in network",
  disclaimer: "Research model.",
});

// Both services behind one stub, each switchable: { written: 'ok' | 'down' | 'error', heat: 'ok' | 'down' | '401' | '422' | 'junk' }
function stubServices({ written = "ok", heat = "ok", writtenScores, writtenHeatmap } = {}) {
  return jest.fn(async (url) => {
    const target = String(url);
    if (target.startsWith("http://medgemma.test")) {
      if (written === "down") throw new TypeError("fetch failed");
      if (written === "error") return { ok: false, status: 500, json: async () => ({ error: "model  crashed\nbadly" }) };
      return { ok: true, status: 200, json: async () => ({ success: true, findings: "Right lower zone opacity.", pathology_scores: writtenScores, heatmap: writtenHeatmap }) };
    }
    if (target.startsWith("http://xray.test")) {
      if (heat === "down") throw new TypeError("fetch failed");
      if (heat === "401") return { ok: false, status: 401, json: async () => ({ detail: "bad key" }) };
      if (heat === "422") return { ok: false, status: 422, json: async () => ({ detail: "The file is not a readable image" }) };
      if (heat === "junk") return { ok: true, status: 200, json: async () => ({ heatmap: "javascript:alert(1)", pathology_scores: { A: 9 } }) };
      return { ok: true, status: 200, json: async () => heatmapBody() };
    }
    throw new Error(`unexpected request to ${target}`);
  });
}

describeDb("X-ray analysis: written findings and heat map (integration)", () => {
  let request;
  let prisma;
  const tokens = {};
  const realFetch = global.fetch;
  const auth = (who) => ({ Authorization: `Bearer ${tokens[who]}` });
  const analyze = (who = "doctor") => request.post("/api/xray/analyze").set(auth(who)).attach("file", IMAGE, { filename: "chest.png", contentType: "image/png" });
  const makeUser = (data) => prisma.user.create({ data: { password: "x", phoneNumber: "0300", hospital: "H", ...data } });

  beforeAll(async () => {
    request = require("supertest")(require("../app"));
    prisma = require("../utils/prisma");
    await prisma.$executeRawUnsafe('TRUNCATE "AuditLog","Session","User","DoctorProfile","ReceptionistProfile" RESTART IDENTITY CASCADE');
    for (const [key, role] of [["doctor", "DOCTOR"], ["reception", "RECEPTIONIST"], ["student", "STUDENT"]]) {
      const user = await makeUser({ fullName: key, email: `${key}@t.io`, role });
      tokens[key] = await tokenFor(prisma, user.id);
    }
  });

  beforeEach(() => {
    process.env.XRAY_AI_URL = "http://medgemma.test";
    process.env.XRAY_HEATMAP_URL = "http://xray.test";
    process.env.XRAY_HEATMAP_API_KEY = "heat-secret";
  });

  afterEach(() => {
    global.fetch = realFetch;
    delete process.env.XRAY_AI_URL;
    delete process.env.XRAY_HEATMAP_URL;
    delete process.env.XRAY_HEATMAP_API_KEY;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  test("with both services up the doctor gets the written findings, the heat map and the scores as percentages", async () => {
    global.fetch = stubServices();
    const res = await analyze();
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      success: true,
      findings: "Right lower zone opacity.",
      findings_source: "medgemma",
      heatmap: PNG,
      pathology_scores: { Pneumonia: 62, Effusion: 5 },
      heatmap_target: "Pneumonia",
      warnings: [],
    });
    expect(res.body.disclaimer).toBeTruthy();
  });

  test("says which service the scores came from: the heat-map classifier's are not probabilities, MedGemma's may be", async () => {
    global.fetch = stubServices();
    expect((await analyze()).body.scores_source).toBe("classifier");

    global.fetch = stubServices({ writtenScores: { Pneumonia: 80 } });
    const both = await analyze();
    expect(both.body.pathology_scores).toEqual({ Pneumonia: 80 });
    expect(both.body.scores_source).toBe("medgemma");

    delete process.env.XRAY_HEATMAP_URL;
    global.fetch = stubServices();
    expect((await analyze()).body.scores_source).toBeUndefined();
  });

  test("a heat map or scores from the written service that fail the check never reach the browser", async () => {
    global.fetch = stubServices({ writtenHeatmap: "javascript:alert(1)", writtenScores: { Pneumonia: 400 } });
    const res = await analyze();
    expect(res.status).toBe(200);
    expect(res.body.findings).toBe("Right lower zone opacity.");
    expect(res.body.findings_source).toBe("medgemma");
    // what is shown instead is the heat-map service's own, already checked, heat map and scores
    expect(res.body.heatmap).toBe(PNG);
    expect(res.body.scores_source).toBe("classifier");
    expect(res.body.pathology_scores).toEqual({ Pneumonia: 62, Effusion: 5 });
    expect(res.body.warnings.join(" ")).toContain("heat map that could not be used");
    expect(res.body.warnings.join(" ")).toContain("scores that did not make sense");
  });

  test("a failure message from the written service keeps its words and loses only the extra whitespace", async () => {
    global.fetch = stubServices({ written: "error" });
    const res = await analyze();
    expect(res.status).toBe(200);
    expect(res.body.warnings.join(" ")).toContain("Written findings are unavailable: model crashed badly");
  });

  test("the image goes to both services, the key only to the heat-map service, and nothing about the doctor", async () => {
    const stub = stubServices();
    global.fetch = stub;
    await analyze();
    const calls = stub.mock.calls.map(([url, init]) => ({ url: String(url), init }));
    expect(calls.map((c) => c.url).sort()).toEqual(["http://medgemma.test/analyze", "http://xray.test/heatmap"]);
    const heat = calls.find((c) => c.url.includes("xray.test"));
    const written = calls.find((c) => c.url.includes("medgemma.test"));
    expect(heat.init.headers["X-Xray-Key"]).toBe("heat-secret");
    expect(JSON.stringify(written.init.headers)).not.toContain("heat-secret");
    for (const call of calls) {
      const fields = [...call.init.body.keys()];
      expect(fields).toEqual(["file"]);
    }
  });

  test("with only the heat-map service configured, the findings are a plain list of scores", async () => {
    delete process.env.XRAY_AI_URL;
    global.fetch = stubServices();
    const res = await analyze();
    expect(res.status).toBe(200);
    expect(res.body.findings_source).toBe("classifier");
    expect(res.body.findings).toMatch(/Pneumonia: 62%/);
    expect(res.body.findings).toMatch(/not diagnoses/);
    expect(res.body.heatmap).toBe(PNG);
  });

  test("with only the written service configured, the response is as it was before the heat map existed", async () => {
    delete process.env.XRAY_HEATMAP_URL;
    global.fetch = stubServices();
    const res = await analyze();
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ success: true, findings: "Right lower zone opacity.", findings_source: "medgemma", warnings: [] });
    expect(res.body.heatmap).toBeUndefined();
  });

  test("if the written service is down the heat map still comes back, with a warning", async () => {
    global.fetch = stubServices({ written: "down" });
    const res = await analyze();
    expect(res.status).toBe(200);
    expect(res.body.findings_source).toBe("classifier");
    expect(res.body.heatmap).toBe(PNG);
    expect(res.body.warnings.join(" ")).toMatch(/Written findings are unavailable/);
  });

  test("if the heat-map service is down the written findings still come back, with a warning that does not leak details", async () => {
    global.fetch = stubServices({ heat: "down" });
    const res = await analyze();
    expect(res.status).toBe(200);
    expect(res.body.findings).toBe("Right lower zone opacity.");
    expect(res.body.heatmap).toBeUndefined();
    expect(res.body.warnings.join(" ")).toMatch(/Heat map is unavailable/);
    expect(JSON.stringify(res.body)).not.toMatch(/fetch failed|heat-secret|xray\.test/);
  });

  test("a refused key and a nonsensical answer are warnings too, and never reach the page", async () => {
    for (const heat of ["401", "junk"]) {
      global.fetch = stubServices({ heat });
      const res = await analyze();
      expect(res.status).toBe(200);
      expect(res.body.heatmap).toBeUndefined();
      expect(res.body.pathology_scores).toBeUndefined();
      expect(JSON.stringify(res.body)).not.toMatch(/javascript:|bad key|heat-secret/);
    }
  });

  test("with both down the doctor gets a bad-gateway answer", async () => {
    global.fetch = stubServices({ written: "down", heat: "down" });
    const res = await analyze();
    expect(res.status).toBe(502);
    expect(res.body.message).toBeTruthy();
    expect(JSON.stringify(res.body)).not.toMatch(/fetch failed|heat-secret/);
  });

  test("when the only service rejects the image as unreadable, the doctor is told so with a 400", async () => {
    delete process.env.XRAY_AI_URL;
    global.fetch = stubServices({ heat: "422" });
    const res = await analyze();
    expect(res.status).toBe(400);
    expect(res.body.message).toBe("The file is not a readable image");
  });

  test("nothing configured is a clear 503, and no request leaves the server", async () => {
    delete process.env.XRAY_AI_URL;
    delete process.env.XRAY_HEATMAP_URL;
    const stub = stubServices();
    global.fetch = stub;
    const res = await analyze();
    expect(res.status).toBe(503);
    expect(stub).not.toHaveBeenCalled();
  });

  test("only doctors may analyse an image, and nothing is sent for anyone else", async () => {
    const stub = stubServices();
    global.fetch = stub;
    for (const who of ["reception", "student"]) expect((await analyze(who)).status).toBe(403);
    expect((await request.post("/api/xray/analyze").attach("file", IMAGE, { filename: "c.png", contentType: "image/png" })).status).toBe(401);
    expect(stub).not.toHaveBeenCalled();
  });

  test("a request without a file is a 400 and a non-image file is refused", async () => {
    const stub = stubServices();
    global.fetch = stub;
    expect((await request.post("/api/xray/analyze").set(auth("doctor"))).status).toBe(400);
    const text = await request.post("/api/xray/analyze").set(auth("doctor")).attach("file", Buffer.from("hello"), { filename: "x.txt", contentType: "text/plain" });
    expect(text.status).toBeGreaterThanOrEqual(400);
    expect(stub).not.toHaveBeenCalled();
  });

  test("health reports each service and is a 503 when none is configured", async () => {
    global.fetch = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({}) }));
    const up = await request.get("/api/xray/health");
    expect(up.body).toMatchObject({ status: "online", findings: "online", heatmap: "online" });

    global.fetch = jest.fn(async (url) => {
      if (String(url).includes("xray.test")) throw new TypeError("fetch failed");
      return { ok: true, status: 200, json: async () => ({}) };
    });
    const partial = await request.get("/api/xray/health");
    expect(partial.status).toBe(200);
    expect(partial.body).toMatchObject({ status: "online", findings: "online", heatmap: "offline" });

    delete process.env.XRAY_AI_URL;
    delete process.env.XRAY_HEATMAP_URL;
    expect((await request.get("/api/xray/health")).status).toBe(503);
  });
});
