// Disease radar: combining sources, checking Claude's claims, the WHO and weather sources, and the snapshot.
// No network: every source is a fake.
const { combine, refreshCity, getHistory } = require("../services/outbreak/outbreakService");
const { verifySignals, collectSources, parseAnswer, trusted } = require("../services/outbreak/claudeSource");
const { fetchWho } = require("../services/outbreak/whoSource");
const { mosquitoRisk } = require("../services/outbreak/weatherSource");
const { localLevel, topDisease, earsDetect, countLocalCases } = require("../services/outbreak/localCasesSource");
const { airRisk } = require("../services/outbreak/airQualitySource");
const { matchOutbreakDisease } = require("../services/outbreak/diseases");
const { sanitizeModelResponse } = require("../services/diagnosisModelService");

const NOW = new Date("2026-12-09T10:00:00Z");
const NIH = "https://www.nih.org.pk/wp-content/uploads/2026/12/IDSRS-Weekly-Report-48-2026.pdf";

describe("disease names", () => {
  test("surveillance wording maps onto the model's diseases; non-communicable ones never match", () => {
    expect(matchOutbreakDisease("Cholera - Pakistan")).toBe("gastroenteritis");
    expect(matchOutbreakDisease("Arboviral diseases (chikungunya, dengue, Zika) - Global")).toBe("dengue");
    expect(matchOutbreakDisease("XDR typhoid in Karachi")).toBe("typhoid");
    expect(matchOutbreakDisease("Heart attack cases")).toBeNull();
  });
});

describe("combine", () => {
  test("a high signal confirmed by a second source is HIGH (x2.0); alone it is MEDIUM (x1.5)", () => {
    const claude = [{ disease: "dengue", level: "high", site: "nih.org.pk", summary: "rising", quote: "q", quoteVerified: true, date: "2026-12-05", url: NIH }];
    const weather = { risk: "high", rainMm: 62, meanTempC: 27, days: 14, diseases: ["dengue", "malaria"] };
    const both = combine({ claude, weather });
    const dengue = both.find((d) => d.disease === "dengue");
    expect(dengue).toMatchObject({ level: "high", factor: 2.0 });
    expect(dengue.sources.map((s) => s.source).sort()).toEqual(["nih", "weather"]);
    // weather alone never goes above MEDIUM (risk, not cases)
    expect(both.find((d) => d.disease === "malaria")).toMatchObject({ level: "medium", factor: 1.5 });
    expect(combine({ claude }).find((d) => d.disease === "dengue")).toMatchObject({ level: "medium", factor: 1.5 });
  });

  test("weak signals are shown but not applied", () => {
    const who = [{ disease: "dengue", scope: "global", title: "Dengue - Global", date: "2026-12-03", url: "https://www.who.int/x" }];
    expect(combine({ who })[0]).toMatchObject({ disease: "dengue", level: "low", factor: 1.0 });
  });

  test("air quality alone raises pneumonia and bronchitis to MEDIUM at most", () => {
    expect(airRisk({ pm25Mean: 120 })).toBe("high");
    expect(airRisk({ pm25Mean: 40 })).toBe("medium");
    expect(airRisk({ pm25Mean: 12 })).toBe("low");
    const air = { risk: "high", pm25Mean: 140, days: 7, diseases: ["pneumonia", "bronchitis"] };
    const out = combine({ air });
    expect(out.map((d) => [d.disease, d.level, d.factor])).toEqual([["pneumonia", "medium", 1.5], ["bronchitis", "medium", 1.5]]);
    expect(out[0].sources[0].source).toBe("air");
  });

  test("older snapshots without a daily series use this week against the usual week", () => {
    expect(localLevel({ recent: 6, baselineWeekly: 1 })).toBe("high");
    expect(localLevel({ recent: 3, baselineWeekly: 1 })).toBe("medium");
    expect(localLevel({ recent: 2, baselineWeekly: 0 })).toBeNull();
    expect(topDisease(JSON.stringify([{ condition: "Dengue fever" }]))).toBe("dengue");
    expect(topDisease("not json")).toBeNull();
  });
});

describe("Claude's claims are checked against what it really read", () => {
  const blocks = [
    { type: "web_search_tool_result", content: [{ type: "web_search_result", url: "https://www.dawn.com/news/1", title: "x" }] },
    { type: "web_fetch_tool_result", content: { type: "web_fetch_result", url: NIH, content: { type: "document", source: { type: "text", data: "Islamabad   Dengue 212 suspected cases reported this week." } } } },
    { type: "text", text: "{\"signals\":[]}", citations: [{ url: "https://www.dawn.com/news/1", cited_text: "Dengue cases rise to 300 in the twin cities" }] },
  ];
  const sources = collectSources(blocks);
  const signal = (over) => ({ disease: "dengue", level: "high", summary: "s", cases: 212, period: "week 48", date: "2026-12-05", url: NIH, quote: "Dengue 212 suspected cases", ...over });

  test("the trail lists each search with its results and each page opened", () => {
    const trail = collectSources([
      { type: "server_tool_use", id: "s1", name: "web_search", input: { query: "Islamabad dengue" } },
      { type: "web_search_tool_result", tool_use_id: "s1", content: [{ type: "web_search_result", url: "https://www.dawn.com/news/1", title: "Dengue rise", page_age: "2 days ago" }] },
      { type: "server_tool_use", id: "f1", name: "web_fetch", input: { url: NIH } },
      { type: "web_fetch_tool_result", tool_use_id: "f1", content: { type: "web_fetch_tool_error", error_code: "url_not_accessible" } },
    ]).trail;
    expect(trail.searches).toEqual([{ query: "Islamabad dengue", error: null, results: [{ url: "https://www.dawn.com/news/1", title: "Dengue rise", site: "dawn.com", age: "2 days ago" }] }]);
    expect(trail.fetched[0]).toMatchObject({ url: NIH, site: "nih.org.pk", ok: false, error: "url_not_accessible" });
  });

  test("a quote found in the fetched page is verified and keeps its level", () => {
    const { signals, rejected } = verifySignals({ signals: [signal()] }, sources, NOW);
    expect(rejected).toEqual([]);
    expect(signals[0]).toMatchObject({ disease: "dengue", level: "high", quoteVerified: true, site: "nih.org.pk" });
  });

  test("a quote backed by an API citation is verified; an unmatched quote is downgraded one level", () => {
    const cited = verifySignals({ signals: [signal({ url: "https://www.dawn.com/news/1", quote: "cases rise to 300 in the twin cities" })] }, sources, NOW);
    expect(cited.signals[0]).toMatchObject({ level: "high", quoteVerified: true });
    const unmatched = verifySignals({ signals: [signal({ quote: "Dengue 9000 cases in Islamabad today" })] }, sources, NOW);
    expect(unmatched.signals[0]).toMatchObject({ level: "medium", claimedLevel: "high", quoteVerified: false });
  });

  test("made-up pages, untrusted sites, old dates and other diseases are rejected", () => {
    const { signals, rejected } = verifySignals({
      signals: [
        signal({ url: "https://www.nih.org.pk/never-opened.pdf" }),
        signal({ url: "https://randomblog.example.com/dengue" }),
        signal({ date: "2026-09-01" }),
        signal({ disease: "heart_attack" }),
        signal({ quote: "" }),
      ],
    }, sources, NOW);
    expect(signals).toEqual([]);
    expect(rejected.map((r) => r.reason)).toEqual([
      "the page was not in the search or fetch results", "not a trusted site", "missing or old date", "not an outbreak disease", "no quote",
    ]);
  });

  test("trusted sites and JSON parsing", () => {
    expect(trusted("https://www.nih.org.pk/x.pdf")).toBe(true);
    expect(trusted("https://nih.org.pk.evil.com/x")).toBe(false);
    expect(parseAnswer([{ type: "text", text: "Here: {\"signals\":[{\"disease\":\"dengue\"}]} done" }])).toEqual({ signals: [{ disease: "dengue" }] });
    expect(parseAnswer([{ type: "text", text: "no json" }])).toBeNull();
  });
});

describe("direct sources", () => {
  test("WHO: Pakistan alerts are kept, unrelated ones ignored", async () => {
    const fetchImpl = async () => ({ ok: true, json: async () => ({ value: [
      { Title: "Dengue - Pakistan", PublicationDate: "2026-11-20T00:00:00Z", UrlName: "2026-DON600" },
      { Title: "Arboviral diseases (chikungunya, dengue, Zika) - Global", PublicationDate: "2026-12-03T00:00:00Z", UrlName: "2026-DON610" },
      { Title: "Ebola disease - Democratic Republic of the Congo", PublicationDate: "2026-12-04T00:00:00Z", UrlName: "2026-DON611" },
    ] }) });
    const items = await fetchWho({ fetchImpl, now: NOW });
    expect(items.map((i) => [i.disease, i.scope])).toEqual([["dengue", "pakistan"], ["dengue", "global"]]);
  });

  test("weather: warm and wet is high mosquito risk; cold is low", () => {
    expect(mosquitoRisk({ rainMm: 62, meanTempC: 27 })).toBe("high");
    expect(mosquitoRisk({ rainMm: 20, meanTempC: 25 })).toBe("medium");
    expect(mosquitoRisk({ rainMm: 80, meanTempC: 9 })).toBe("low");
  });
});

describe("refreshCity", () => {
  test("stores a snapshot; a failed source is recorded and the others still count", async () => {
    const created = [];
    const db = { outbreakSnapshot: { create: async ({ data }) => (created.push(data), { id: 1, createdAt: NOW, ...data }) } };
    await refreshCity("islamabad", {
      db,
      fetchWho: async () => { throw new Error("WHO down"); },
      fetchWeather: async () => ({ risk: "high", rainMm: 70, meanTempC: 28, days: 14, diseases: ["dengue", "malaria"] }),
      fetchAirQuality: async () => ({ risk: "low", pm25Mean: 20, days: 7, diseases: ["pneumonia", "bronchitis"] }),
      countLocalCases: async () => ({ dengue: { recent: 6, baselineWeekly: 1 } }),
      fetchClaudeSignals: async () => ({ signals: [], rejected: [], nihReport: null, model: "fake" }),
    }, { withClaude: true });
    const snap = created[0];
    expect(snap.city).toBe("islamabad");
    expect(snap.sources.who).toMatchObject({ ok: false, error: "WHO down" });
    expect(snap.sources.local.counts).toEqual({ dengue: { recent: 6, baselineWeekly: 1 } });
    expect(snap.sources.claude).toMatchObject({ ok: true, model: "fake", signals: [] });
    expect(snap.data.diseases.find((d) => d.disease === "dengue")).toMatchObject({ level: "high", factor: 2.0 });
  });

  test("the automatic refresh does not call Claude: it reuses the last Claude result", async () => {
    const lastSignal = { disease: "typhoid", level: "medium", site: "dawn.com", summary: "XDR typhoid cases", quote: "q", quoteVerified: true, date: "2026-12-07", url: "https://www.dawn.com/news/1" };
    const created = [];
    const db = {
      outbreakSnapshot: {
        findMany: async () => [{ createdAt: NOW, sources: { claude: { ok: true, signals: [lastSignal], model: "claude-sonnet-5-5" } } }],
        create: async ({ data }) => (created.push(data), { id: 2, createdAt: NOW, ...data }),
      },
    };
    const claude = jest.fn();
    await refreshCity("lahore", {
      db,
      fetchWho: async () => [],
      fetchWeather: async () => ({ risk: "low", rainMm: 0, meanTempC: 12, days: 14, diseases: ["dengue", "malaria"] }),
      fetchAirQuality: async () => { throw new Error("air down"); },
      fetchClaudeSignals: claude,
    });
    expect(claude).not.toHaveBeenCalled();
    expect(created[0].sources.claude).toMatchObject({ ok: true, reusedFrom: NOW });
    expect(created[0].data.diseases.find((d) => d.disease === "typhoid")).toMatchObject({ level: "medium", factor: 1.5 });
  });
});

describe("claudeAllowedNow (paid search at most once per city every 12 hours)", () => {
  const { claudeAllowedNow } = require("../services/outbreak/outbreakService");
  const db = (rows) => ({ outbreakSnapshot: { findMany: async () => rows } });
  const saved = { key: process.env.ANTHROPIC_API_KEY, env: process.env.NODE_ENV };
  beforeAll(() => {
    process.env.ANTHROPIC_API_KEY = "test-key-not-used";
    process.env.NODE_ENV = "development"; // claudeEnabled() is false under test; nothing is called here
  });
  afterAll(() => {
    process.env.ANTHROPIC_API_KEY = saved.key;
    process.env.NODE_ENV = saved.env;
  });

  test("allowed when Claude has not run in the last 12 hours", async () => {
    expect(await claudeAllowedNow("islamabad", db([]))).toEqual({ allowed: true });
    // a snapshot that only reused an older Claude result does not count as a run
    expect((await claudeAllowedNow("islamabad", db([{ createdAt: new Date(), sources: { claude: { ok: true, reusedFrom: new Date() } } }]))).allowed).toBe(true);
  });

  test("refused after a recent run, with the time it is allowed again", async () => {
    const last = new Date(Date.now() - 2 * 3600000);
    const result = await claudeAllowedNow("islamabad", db([{ createdAt: last, sources: { claude: { ok: true } } }]));
    expect(result.allowed).toBe(false);
    expect(new Date(result.nextAllowed).getTime()).toBe(last.getTime() + 12 * 3600000);
  });
});

describe("engine response", () => {
  test("outbreak fields pass through the sanitiser and factors stay within 1-2.5", () => {
    const clean = sanitizeModelResponse({
      status: "ok", engine: "v2", probabilities: [{ disease: "dengue", probability: 0.8 }],
      top: [{ disease: "dengue", probability: 0.8, probabilityWithoutOutbreak: 0.6 }],
      outbreak: {
        city: "Islamabad", applied: [{ disease: "dengue", label: "Dengue fever", factor: 9 }, { disease: "BAD id", factor: 2 }],
        impact: [{ disease: "dengue", label: "Dengue fever", factor: 1.5, probability: 0.3, probabilityWithoutOutbreak: 0.22 }, { disease: "x y", probability: 2 }],
      },
    });
    expect(clean.top[0].probabilityWithoutOutbreak).toBe(0.6);
    expect(clean.outbreak).toEqual({
      city: "Islamabad", applied: [{ disease: "dengue", label: "Dengue fever", factor: 2.5 }],
      impact: [{ disease: "dengue", label: "Dengue fever", factor: 1.5, probability: 0.3, probabilityWithoutOutbreak: 0.22 }],
    });
  });
});

describe("CDC EARS C1/C2/C3 on MedPilot's own cases", () => {
  const flat = (n, v = 0) => new Array(n).fill(v);

  test("a quiet series raises no alarm; a sudden rise alarms C1, C2 and C3", () => {
    expect(earsDetect(flat(35)).alarms).toEqual([]);
    const spike = [...flat(32), 2, 3, 4];
    const ears = earsDetect(spike);
    expect(ears.alarms.sort()).toEqual(["c1", "c2", "c3"]);
    expect(ears.c1).toBeGreaterThan(3);
    expect(localLevel({ recent: 9, baselineWeekly: 0, ears })).toBe("high");
  });

  test("normal day-to-day ups and downs are not an outbreak; a few cases are not enough", () => {
    const noisy = Array.from({ length: 35 }, (_, i) => [1, 3, 0, 2, 4, 1, 2][i % 7]);
    expect(earsDetect(noisy).alarms).toEqual([]);
    const small = earsDetect([...flat(34), 2]);
    expect(small.alarms.length).toBeGreaterThan(0);
    expect(localLevel({ recent: 2, baselineWeekly: 0, ears: small })).toBeNull();
  });

  test("countLocalCases builds the daily series from saved reports", async () => {
    const at = (daysAgo) => new Date(NOW.getTime() - daysAgo * 86400000 - 3600000);
    const rows = [0, 0, 1, 1, 2].map((d) => ({ differentials: JSON.stringify([{ condition: "Dengue fever" }]), createdAt: at(d) }));
    const counts = await countLocalCases({ db: { diagnosisReport: { findMany: async () => rows } }, now: NOW });
    expect(counts.dengue.recent).toBe(5);
    expect(counts.dengue.daily.slice(-3)).toEqual([1, 2, 2]);
    expect(localLevel(counts.dengue)).toBe("high");
  });
});

describe("history (trend chart)", () => {
  test("one point per day and a trend per disease", async () => {
    const day = (n) => new Date(NOW.getTime() - n * 86400000);
    const snap = (n, level) => ({ createdAt: day(n), data: { diseases: [{ disease: "dengue", label: "Dengue fever", level }] } });
    const rows = [...[13, 12, 11, 10, 9, 8, 7].map((n) => snap(n, "low")), ...[6, 5, 4, 3, 2, 1, 0].map((n) => snap(n, "high"))];
    const h = await getHistory("islamabad", { db: { outbreakSnapshot: { findMany: async () => rows } }, days: 14, now: NOW });
    expect(h.timeline).toHaveLength(14);
    expect(h.daysWithData).toBe(14);
    expect(h.diseases).toEqual([{ disease: "dengue", label: "Dengue fever", trend: "rising", current: "high" }]);
  });
});
