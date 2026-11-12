const { createLiteratureService } = require("../services/literatureService");

const SEARCH = { esearchresult: { count: "2", idlist: ["111", "222"] } };
const SUMMARY = {
  result: {
    uids: ["111", "222"],
    111: { uid: "111", title: "One", source: "J1", pubdate: "2024", authors: [] },
    222: { uid: "222", title: "Two", source: "J2", pubdate: "2023", authors: [] },
  },
};

function makeService(overrides = {}) {
  let clock = 1_000_000;
  const calls = [];
  const fetchImpl =
    overrides.fetchImpl ||
    jest.fn(async (url) => {
      calls.push(String(url));
      const body = String(url).includes("esearch") ? SEARCH : SUMMARY;
      return { ok: true, status: 200, json: async () => body };
    });
  const sleeps = [];
  const service = createLiteratureService({
    fetchImpl,
    now: () => clock,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
    env: overrides.env || {},
  });
  return { service, fetchImpl, calls, sleeps, advance: (ms) => (clock += ms) };
}

describe("literature search", () => {
  test("searches then summarises and returns normalised results", async () => {
    const { service, calls } = makeService();
    const out = await service.search("sepsis fluids", { filter: "trials", limit: 5 });

    expect(out).toMatchObject({ query: "sepsis fluids", total: 2, source: "PubMed", cached: false });
    expect(out.results.map((r) => r.pmid)).toEqual(["111", "222"]);
    expect(calls[0]).toContain("esearch.fcgi");
    expect(new URL(calls[0]).searchParams.get("term")).toBe("(sepsis fluids) AND randomized controlled trial[pt]");
    expect(calls[0]).toContain("retmax=5");
    expect(calls[1]).toContain("esummary.fcgi");
    expect(new URL(calls[1]).searchParams.get("id")).toBe("111,222");
  });

  test("sends nothing but the search text, tool name and optional contact details", async () => {
    const { service, calls } = makeService({ env: { NCBI_EMAIL: "lab@example.org", NCBI_API_KEY: "k123" } });
    await service.search("asthma children");
    const params = new URL(calls[0]).searchParams;
    expect([...params.keys()].sort()).toEqual(["api_key", "db", "email", "retmax", "retmode", "sort", "term", "tool"]);
    expect(params.get("tool")).toBe("medpilot-ai");
  });

  test("serves a repeat search from the cache without calling NCBI", async () => {
    const { service, fetchImpl } = makeService();
    await service.search("sepsis fluids");
    const second = await service.search("  Sepsis   Fluids ");
    expect(second.cached).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  test("the cache expires", async () => {
    const { service, fetchImpl, advance } = makeService();
    await service.search("sepsis fluids");
    advance(16 * 60 * 1000);
    const again = await service.search("sepsis fluids");
    expect(again.cached).toBe(false);
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

  test("spaces outbound calls to stay under NCBI's limit", async () => {
    const { service, sleeps } = makeService();
    await service.search("sepsis fluids");
    expect(sleeps.length).toBeGreaterThan(0);
    expect(Math.min(...sleeps)).toBeGreaterThan(0);
  });

  test("returns an empty list without a second call when nothing matches", async () => {
    const fetchImpl = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ esearchresult: { count: "0", idlist: [] } }),
    }));
    const { service } = makeService({ fetchImpl });
    const out = await service.search("zzzz qqqq");
    expect(out).toMatchObject({ total: 0, results: [] });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  test("rejects a query that is too short before calling anything", async () => {
    const { service, fetchImpl } = makeService();
    await expect(service.search("ab")).rejects.toMatchObject({ statusCode: 400 });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  test("clamps the limit", async () => {
    const { service, calls } = makeService();
    await service.search("sepsis fluids", { limit: 500 });
    expect(calls[0]).toContain("retmax=20");
  });

  test("maps an unreachable PubMed to 502 and a timeout to 504", async () => {
    const down = makeService({
      fetchImpl: jest.fn(async () => {
        throw new Error("ECONNREFUSED");
      }),
    });
    await expect(down.service.search("sepsis fluids")).rejects.toMatchObject({ statusCode: 502 });

    const slow = makeService({
      fetchImpl: jest.fn(async () => {
        const e = new Error("timed out");
        e.name = "TimeoutError";
        throw e;
      }),
    });
    await expect(slow.service.search("sepsis fluids")).rejects.toMatchObject({ statusCode: 504 });
  });

  test("maps NCBI rate limiting to 503 and never caches a failure", async () => {
    const fetchImpl = jest.fn(async () => ({ ok: false, status: 429, json: async () => ({}) }));
    const { service } = makeService({ fetchImpl });
    await expect(service.search("sepsis fluids")).rejects.toMatchObject({ statusCode: 503 });
    await expect(service.search("sepsis fluids")).rejects.toMatchObject({ statusCode: 503 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  test("bounds the cache size", async () => {
    const { service } = makeService();
    for (let i = 0; i < 250; i += 1) await service.search(`query number ${i}`);
    expect(service.cacheSize()).toBeLessThanOrEqual(200);
  });
});
