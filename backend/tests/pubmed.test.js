const { normalizeQuery, buildSearchTerm, parseSearchResponse, parseSummaryResponse, FILTERS } = require("../utils/pubmed");

describe("normalizeQuery", () => {
  test("trims and collapses whitespace and strips control characters", () => {
    expect(normalizeQuery("  type 2   diabetes\n\tmetformin\u0000 ")).toBe("type 2 diabetes metformin");
  });

  test.each([["ab"], ["   "], [""], [null], [undefined], [42]])("rejects %p as too short or not text", (input) => {
    expect(normalizeQuery(input)).toBeNull();
  });

  test("rejects queries over 200 characters", () => {
    expect(normalizeQuery("a".repeat(201))).toBeNull();
    expect(normalizeQuery("a".repeat(200))).toHaveLength(200);
  });
});

describe("buildSearchTerm", () => {
  test("returns the text untouched when no filter is chosen", () => {
    expect(buildSearchTerm("sepsis fluids", "none")).toBe("sepsis fluids");
    expect(buildSearchTerm("sepsis fluids", undefined)).toBe("sepsis fluids");
  });

  test("wraps the user text so a filter cannot be bypassed by operators in it", () => {
    expect(buildSearchTerm("a OR b", "trials")).toBe(`(a OR b) AND ${FILTERS.trials}`);
  });

  test("an unknown filter is ignored rather than injected", () => {
    expect(buildSearchTerm("sepsis", "x] OR [all")).toBe("sepsis");
  });
});

describe("parseSearchResponse", () => {
  test("reads the count and ids, ignoring everything else", () => {
    const parsed = parseSearchResponse({
      esearchresult: { count: "1234", idlist: ["11", "22", "abc", "33"], querytranslation: "ignored", extra: { x: 1 } },
    });
    expect(parsed).toEqual({ total: 1234, ids: ["11", "22", "33"] });
  });

  test("tolerates a missing or malformed body", () => {
    expect(parseSearchResponse(null)).toEqual({ total: 0, ids: [] });
    expect(parseSearchResponse({ esearchresult: { count: "nope", idlist: "x" } })).toEqual({ total: 0, ids: [] });
  });
});

describe("parseSummaryResponse", () => {
  const body = {
    result: {
      uids: ["111", "222"],
      111: {
        uid: "111",
        title: "Metformin and outcomes.",
        source: "Lancet",
        pubdate: "2023 Jan 5",
        authors: [{ name: "Smith J" }, { name: "Lee K" }, { name: "Khan A" }, { name: "Ali S" }],
        articleids: [{ idtype: "pubmed", value: "111" }, { idtype: "doi", value: "10.1000/xyz" }],
        pubtype: ["Randomized Controlled Trial", "Journal Article"],
        secret: "dropped",
      },
      222: { uid: "222", title: "<script>alert(1)</script>Safe title", source: "BMJ", pubdate: "2020", authors: [] },
    },
  };

  test("keeps only whitelisted fields, in the order requested", () => {
    const [first] = parseSummaryResponse(body, ["111", "222"]);
    expect(first).toEqual({
      pmid: "111",
      title: "Metformin and outcomes.",
      journal: "Lancet",
      published: "2023 Jan 5",
      year: 2023,
      authors: "Smith J, Lee K, Khan A, et al.",
      doi: "10.1000/xyz",
      types: ["Randomized Controlled Trial", "Journal Article"],
      url: "https://pubmed.ncbi.nlm.nih.gov/111/",
    });
    expect(first).not.toHaveProperty("secret");
  });

  test("strips markup from titles and tolerates missing fields", () => {
    const rows = parseSummaryResponse(body, ["222"]);
    expect(rows[0].title).toBe("alert(1)Safe title");
    expect(rows[0]).toMatchObject({ authors: "", doi: null, types: [], year: 2020 });
  });

  test("skips ids NCBI did not return", () => {
    expect(parseSummaryResponse(body, ["999", "111"]).map((r) => r.pmid)).toEqual(["111"]);
    expect(parseSummaryResponse(null, ["1"])).toEqual([]);
  });
});
