const { cleanBody, summarise, isConfigured, requestHeatmap, HeatmapError } = require("../services/xrayHeatmapService");

const PNG = "data:image/png;base64,iVBORw0KGgo=";
const body = (over = {}) => ({
  heatmap: PNG,
  pathology_scores: { Pneumonia: 0.62, Effusion: 0.05, Lung_Opacity: 0.4 },
  top_findings: [
    { finding: "Pneumonia", score: 0.62 },
    { finding: "Lung_Opacity", score: 0.4 },
  ],
  target: "Pneumonia",
  model: "stand-in network",
  disclaimer: "Research model.",
  ...over,
});

describe("cleanBody", () => {
  test("turns scores into percentages with readable names", () => {
    const result = cleanBody(body());
    expect(result.pathology_scores).toEqual({ Pneumonia: 62, Effusion: 5, "Lung Opacity": 40 });
    expect(result.top_findings[1]).toEqual({ finding: "Lung Opacity", score: 40 });
    expect(result.target).toBe("Pneumonia");
    expect(result.heatmap).toBe(PNG);
  });

  test("passes on whether the map is blank, and only for a real true", () => {
    expect(cleanBody(body({ heatmap_blank: true })).blank).toBe(true);
    expect(cleanBody(body({ heatmap_blank: "true" })).blank).toBe(false);
    expect(cleanBody(body()).blank).toBe(false);
  });

  test("rounds to one decimal place", () => {
    expect(cleanBody(body({ pathology_scores: { Nodule: 0.12349 } })).pathology_scores.Nodule).toBe(12.3);
  });

  test.each([
    ["not a PNG data URL", { heatmap: "data:text/html;base64,PHNjcmlwdD4=" }],
    ["a URL instead of an image", { heatmap: "https://evil.example/x.png" }],
    ["a missing image", { heatmap: undefined }],
    ["an image with markup in it", { heatmap: 'data:image/png;base64,AAAA" onerror="x' }],
    ["a score above 1", { pathology_scores: { Nodule: 1.5 } }],
    ["a negative score", { pathology_scores: { Nodule: -0.1 } }],
    ["a score that is a string", { pathology_scores: { Nodule: "0.5" } }],
    ["NaN as a score", { pathology_scores: { Nodule: NaN } }],
    ["a name with markup", { pathology_scores: { "<img src=x>": 0.5 } }],
    ["no scores", { pathology_scores: {} }],
    ["scores as an array", { pathology_scores: [0.1] }],
    ["too many scores", { pathology_scores: Object.fromEntries(Array.from({ length: 41 }, (_, i) => [`Finding ${String.fromCharCode(65 + (i % 26))}${"x".repeat(i)}`, 0.1])) }],
  ])("refuses %s", (_label, over) => {
    expect(() => cleanBody(body(over))).toThrow(HeatmapError);
  });

  test("refuses an enormous image", () => {
    expect(() => cleanBody(body({ heatmap: `data:image/png;base64,${"A".repeat(6_000_001)}` }))).toThrow(HeatmapError);
  });

  test("drops malformed entries from the ranking instead of passing them on", () => {
    const result = cleanBody(body({ top_findings: [{ finding: "<b>x</b>", score: 0.9 }, { finding: "Nodule", score: "high" }, { finding: "Mass", score: 0.3 }] }));
    expect(result.top_findings).toEqual([{ finding: "Mass", score: 30 }]);
  });

  test("keeps free text short and ignores a target with odd characters", () => {
    const result = cleanBody(body({ model: "m".repeat(500), disclaimer: "d".repeat(900), target: "<script>" }));
    expect(result.model).toHaveLength(120);
    expect(result.disclaimer).toHaveLength(500);
    expect(result.target).toBeUndefined();
  });
});

describe("summarise", () => {
  test("lists the top scores and says they are scores, not diagnoses", () => {
    const text = summarise(cleanBody(body()));
    expect(text).toContain("Pneumonia: 62%");
    expect(text).toMatch(/not diagnoses/);
    expect(text).toMatch(/no written report/);
  });
});

describe("requestHeatmap", () => {
  const realFetch = global.fetch;
  const file = { buffer: Buffer.from("x"), mimetype: "image/png", originalname: "a.png" };
  beforeEach(() => {
    process.env.XRAY_HEATMAP_URL = "http://xray.test/";
    delete process.env.XRAY_HEATMAP_API_KEY;
  });
  afterEach(() => {
    global.fetch = realFetch;
    delete process.env.XRAY_HEATMAP_URL;
    delete process.env.XRAY_HEATMAP_API_KEY;
    delete process.env.XRAY_HEATMAP_TIMEOUT_MS;
  });

  test("is configured only when a URL is set", () => {
    expect(isConfigured()).toBe(true);
    delete process.env.XRAY_HEATMAP_URL;
    expect(isConfigured()).toBe(false);
  });

  test("posts the image to /heatmap with the key header and returns the cleaned body", async () => {
    process.env.XRAY_HEATMAP_API_KEY = "k-123";
    global.fetch = jest.fn(async () => ({ ok: true, status: 200, json: async () => body() }));
    const result = await requestHeatmap(file);
    const [url, init] = global.fetch.mock.calls[0];
    expect(url).toBe("http://xray.test/heatmap");
    expect(init.headers).toEqual({ "X-Xray-Key": "k-123" });
    expect(result.pathology_scores.Pneumonia).toBe(62);
  });

  test("an unreadable image is reported to the user in the service's words", async () => {
    global.fetch = jest.fn(async () => ({ ok: false, status: 422, json: async () => ({ detail: "The file is not a readable image" }) }));
    await expect(requestHeatmap(file)).rejects.toMatchObject({ clientSafe: true, status: 400, message: "The file is not a readable image" });
  });

  test("a refused key is not shown to the user", async () => {
    global.fetch = jest.fn(async () => ({ ok: false, status: 401, json: async () => ({ detail: "Missing or invalid X-ray service key" }) }));
    await expect(requestHeatmap(file)).rejects.toMatchObject({ clientSafe: false });
  });

  test("a service that cannot be reached and one that times out are told apart", async () => {
    global.fetch = jest.fn(async () => {
      throw new TypeError("fetch failed");
    });
    await expect(requestHeatmap(file)).rejects.toMatchObject({ status: 503 });
    global.fetch = jest.fn(async () => {
      throw Object.assign(new Error("timeout"), { name: "TimeoutError" });
    });
    await expect(requestHeatmap(file)).rejects.toMatchObject({ status: 504 });
  });

  test("an answer that is not JSON is a failure, not a crash", async () => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError("bad json");
      },
    }));
    await expect(requestHeatmap(file)).rejects.toBeInstanceOf(HeatmapError);
  });
});
