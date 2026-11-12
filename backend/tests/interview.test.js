const { TREES, getTree } = require("../data/interviewTrees");
const { describeInterviews, describeInterview, summarizeInterview, isVisible } = require("../utils/interview");

describe("interview data integrity", () => {
  test("there are trees and ids are unique", () => {
    expect(TREES.length).toBeGreaterThanOrEqual(8);
    expect(new Set(TREES.map((t) => t.id)).size).toBe(TREES.length);
  });

  describe.each(TREES.map((t) => [t.id, t]))("%s", (_id, tree) => {
    const questions = new Map(tree.questions.map((q) => [q.id, q]));

    test("is complete and cites a source", () => {
      expect(tree.complaint).toBeTruthy();
      expect(tree.sources.length).toBeGreaterThan(0);
      expect(tree.sources.every((s) => s.name)).toBe(true);
      expect(tree.redFlags.length).toBeGreaterThan(0);
    });

    test("question ids are unique and types are known", () => {
      expect(questions.size).toBe(tree.questions.length);
      for (const q of tree.questions) {
        expect(["yesno", "choice", "multi", "number"]).toContain(q.type);
        expect(q.text.trim().length).toBeGreaterThan(5);
      }
    });

    test("options are well formed", () => {
      for (const q of tree.questions.filter((x) => x.type === "choice" || x.type === "multi")) {
        const values = q.options.map((o) => o.value);
        expect(new Set(values).size).toBe(values.length);
        expect(q.options.filter((o) => o.none).length).toBeLessThanOrEqual(1);
        if (q.type === "choice") expect(q.options.every((o) => !o.none)).toBe(true);
      }
    });

    test("number questions have sane bounds", () => {
      for (const q of tree.questions.filter((x) => x.type === "number")) {
        expect(q.min).toBeLessThan(q.max);
        expect(q.unit).toBeTruthy();
      }
    });

    test("the duration question is a number question", () => {
      expect(questions.get(tree.durationQuestion)?.type).toBe("number");
    });

    test("showIf only looks at an earlier question and a value it can take", () => {
      tree.questions.forEach((q, index) => {
        if (!q.showIf) return;
        const earlier = tree.questions.slice(0, index).find((x) => x.id === q.showIf.q);
        expect(earlier).toBeDefined();
        const wanted = q.showIf.in ?? [q.showIf.is];
        const allowed = earlier.type === "yesno" ? ["yes", "no"] : earlier.options.map((o) => o.value);
        wanted.forEach((value) => expect(allowed).toContain(value));
      });
    });

    test("every red-flag rule points at real questions and answers", () => {
      const ids = new Set();
      for (const rule of tree.redFlags) {
        expect(ids.has(rule.id)).toBe(false);
        ids.add(rule.id);
        expect(["emergency", "urgent"]).toContain(rule.level);
        expect(rule.message.length).toBeGreaterThan(20);
        expect((rule.all || []).length + (rule.any || []).length).toBeGreaterThan(0);
        for (const cond of [...(rule.all || []), ...(rule.any || [])]) {
          const q = questions.get(cond.q);
          expect(q).toBeDefined();
          if (cond.gte !== undefined || cond.lte !== undefined) {
            expect(q.type).toBe("number");
            continue;
          }
          const allowed = q.type === "yesno" ? ["yes", "no"] : q.options.map((o) => o.value);
          (cond.in ?? [cond.is]).forEach((value) => expect(allowed).toContain(value));
        }
      }
    });
  });
});

describe("describeInterviews", () => {
  test("lists every complaint with its size", () => {
    const list = describeInterviews();
    expect(list).toHaveLength(TREES.length);
    expect(list[0]).toEqual({
      id: TREES[0].id,
      complaint: TREES[0].complaint,
      summary: TREES[0].summary,
      questionCount: TREES[0].questions.length,
    });
  });

  test("a tree sent to the client carries the questions but not the red-flag rules", () => {
    const tree = describeInterview("chest-pain");
    expect(tree.questions.length).toBeGreaterThan(5);
    expect(tree).not.toHaveProperty("redFlags");
    expect(tree.reviewStatus.reviewed).toBe(false);
  });

  test("an unknown id is a 404", () => {
    expect(() => describeInterview("nope")).toThrow(expect.objectContaining({ statusCode: 404 }));
  });
});

describe("summarizeInterview", () => {
  test("turns answers into the diagnosis-form fields", () => {
    const out = summarizeInterview("chest-pain", {
      duration: 2,
      now: "yes",
      onset: "sudden",
      character: "pressure",
      radiation: ["arm"],
      exertion: "no",
      associated: ["sweating", "nausea"],
      risk: "yes",
      severity: 8,
    });

    expect(out.chiefComplaint).toBe("Chest pain for 2 hours");
    expect(out.symptoms).toEqual([
      "ongoing pain at presentation",
      "central chest pressure or tightness",
      "pain radiating to the arm",
      "diaphoresis",
      "nausea",
      "cardiovascular risk factors",
    ]);
    expect(out.symptomsText).toBe(out.symptoms.join(", "));
    expect(out.notes).toContain("Onset: Suddenly, within seconds or minutes");
    expect(out.notes).toContain("Severity: 8 /10");
    expect(out.notes).toContain("Denies: exertional pattern");
    expect(out.answered).toBe(9);
  });

  test("raises the emergency flag for a classic ACS picture and ranks it first", () => {
    const out = summarizeInterview("chest-pain", {
      character: "pressure",
      radiation: ["arm"],
      associated: ["sweating"],
      exertion: "yes",
    });
    expect(out.redFlags.map((f) => f.id)).toEqual(["acs", "exertional-angina"]);
    expect(out.redFlags[0]).toMatchObject({ level: "emergency" });
    expect(out.hasEmergency).toBe(true);
  });

  test("pressure pain alone is not an emergency flag", () => {
    const out = summarizeInterview("chest-pain", { character: "pressure", now: "no", radiation: ["none"], associated: ["none"] });
    expect(out.redFlags.map((f) => f.id)).not.toContain("acs");
    expect(out.hasEmergency).toBe(false);
  });

  test("numeric rules compare against the number given", () => {
    const flagged = summarizeInterview("fever", { peak: 39.2, confusion: "yes" });
    expect(flagged.redFlags.map((f) => f.id)).toContain("sepsis");
    const cool = summarizeInterview("fever", { peak: 36.9, confusion: "yes" });
    expect(cool.redFlags.map((f) => f.id)).not.toContain("sepsis");
    const prolonged = summarizeInterview("fever", { duration: 9 });
    expect(prolonged.redFlags.map((f) => f.id)).toContain("prolonged");
  });

  test("ignores answers to questions that were never shown", () => {
    const out = summarizeInterview("chest-pain", { character: "pleuritic", radiation: ["arm"] });
    expect(out.symptoms).toEqual(["pleuritic chest pain"]);
    expect(out.redFlags.map((f) => f.id)).not.toContain("acs");
  });

  test("skipped questions are counted and the summary still works with no answers", () => {
    const out = summarizeInterview("headache", {});
    expect(out.answered).toBe(0);
    expect(out.chiefComplaint).toBe("Headache");
    expect(out.symptoms).toEqual([]);
    expect(out.redFlags).toEqual([]);
    expect(out.notes).toBe("");
  });

  test("a none option does not add a symptom", () => {
    const out = summarizeInterview("headache", { associated: ["none"] });
    expect(out.symptoms).toEqual([]);
    expect(out.answered).toBe(1);
  });

  test("dedupes symptoms that several answers produce", () => {
    const out = summarizeInterview("abdominal-pain", { fever: "yes", character: "constant" });
    expect(out.symptoms.filter((s) => s === "fever")).toHaveLength(1);
  });
});

describe("summarizeInterview validation", () => {
  const bad = (id, answers, message) =>
    expect(() => summarizeInterview(id, answers)).toThrow(expect.objectContaining({ statusCode: 400, message: expect.stringMatching(message) }));

  test("rejects unknown questions", () => bad("fever", { nonsense: "yes" }, /Unknown question/));
  test("rejects a yes/no question answered with something else", () => bad("fever", { rigors: "maybe" }, /rigors/));
  test("rejects an option that does not exist", () => bad("chest-pain", { character: "x" }, /character/));
  test("rejects a multi answer that is not a list of options", () => {
    bad("chest-pain", { associated: "sweating" }, /associated/);
    bad("chest-pain", { associated: ["sweating", "bogus"] }, /associated/);
  });
  test("rejects a none option mixed with others", () => bad("chest-pain", { associated: ["none", "sweating"] }, /associated/));
  test("rejects numbers out of range or not numbers", () => {
    bad("fever", { peak: 99 }, /peak/);
    bad("fever", { peak: "hot" }, /peak/);
    bad("fever", { peak: Number.NaN }, /peak/);
    bad("fever", { peak: [38] }, /peak/);
  });
  test("rejects answers that are not an object", () => {
    bad("fever", null, /answers/);
    bad("fever", [], /answers/);
    bad("fever", "yes", /answers/);
  });
  test("rejects inherited property names", () => bad("fever", JSON.parse('{"__proto__x":"yes"}'), /Unknown question/));
  test("an unknown interview is a 404", () => {
    expect(() => summarizeInterview("nope", {})).toThrow(expect.objectContaining({ statusCode: 404 }));
  });
});

describe("isVisible", () => {
  const radiation = getTree("chest-pain").questions.find((q) => q.id === "radiation");
  test("follows the earlier answer", () => {
    expect(isVisible(radiation, { character: "pressure" })).toBe(true);
    expect(isVisible(radiation, { character: "pleuritic" })).toBe(false);
    expect(isVisible(radiation, {})).toBe(false);
  });
  test("a question without a condition is always visible", () => {
    expect(isVisible(getTree("chest-pain").questions[0], {})).toBe(true);
  });
});
