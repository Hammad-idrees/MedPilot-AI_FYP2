const express = require("express");
const request = require("supertest");

const tinyApp = (limiter) => {
  const app = express();
  app.use(limiter);
  app.get("/", (req, res) => res.json({ ok: true }));
  return app;
};

describe("rate limiter", () => {
  afterEach(() => {
    delete process.env.RATE_LIMIT_IN_TEST;
  });

  test("answers 429 with a message once the limit is exceeded", async () => {
    process.env.RATE_LIMIT_IN_TEST = "true";
    const { createLimiter } = require("../middleware/rateLimiters");
    const app = tinyApp(createLimiter({ windowMs: 60000, max: 2, message: "slow down" }));

    expect((await request(app).get("/")).status).toBe(200);
    expect((await request(app).get("/")).status).toBe(200);
    const blocked = await request(app).get("/");
    expect(blocked.status).toBe(429);
    expect(blocked.body.message).toBe("slow down");
  });

  test("is skipped under test by default so suites are not throttled", async () => {
    const { createLimiter } = require("../middleware/rateLimiters");
    const app = tinyApp(createLimiter({ windowMs: 60000, max: 1, message: "x" }));
    expect((await request(app).get("/")).status).toBe(200);
    expect((await request(app).get("/")).status).toBe(200);
  });
});
