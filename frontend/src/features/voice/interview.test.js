import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("../interview/services/interviewService", () => ({ listInterviews: vi.fn(), getInterview: vi.fn(), summarizeInterview: vi.fn() }));
import { getInterview, listInterviews, summarizeInterview } from "../interview/services/interviewService";
import { answerInterview, applyAnswers, coerce, describe as describeState, finishInterview, pickInterview, startInterview } from "./tools/interview";

const tree = {
  id: "chest-pain",
  complaint: "Chest pain",
  questions: [
    { id: "duration", type: "number", text: "How many hours?", unit: "hours", min: 0, max: 720 },
    { id: "now", type: "yesno", text: "Present now?" },
    { id: "onset", type: "choice", text: "How did it start?", options: [{ value: "sudden", label: "Suddenly" }, { value: "gradual", label: "Gradually" }] },
    {
      id: "radiation",
      type: "multi",
      text: "Does it spread?",
      options: [{ value: "arm", label: "Arm" }, { value: "jaw", label: "Jaw" }, { value: "none", label: "No", none: true }],
    },
    { id: "armSide", type: "yesno", text: "Is it the left arm?", showIf: { q: "radiation", in: ["arm"] } },
  ],
};
const fresh = () => ({ id: "chest-pain", tree, answers: {}, skipped: new Set() });

describe("pickInterview", () => {
  const list = [{ id: "chest-pain", complaint: "Chest pain" }, { id: "shortness-of-breath", complaint: "Shortness of breath" }];
  test("matches by id, name, or a phrase containing the name", () => {
    expect(pickInterview(list, "chest pain").id).toBe("chest-pain");
    expect(pickInterview(list, "Shortness of breath").id).toBe("shortness-of-breath");
    expect(pickInterview(list, "he has chest pain since morning").id).toBe("chest-pain");
    expect(pickInterview(list, "toothache")).toBeNull();
    expect(pickInterview(list, "")).toBeNull();
  });
});

describe("coerce", () => {
  const q = (id) => tree.questions.find((x) => x.id === id);
  test("yes/no accepts spoken forms only", () => {
    expect(coerce(q("now"), "Yes")).toEqual({ ok: true, value: "yes" });
    expect(coerce(q("now"), "no")).toEqual({ ok: true, value: "no" });
    expect(coerce(q("now"), "maybe").ok).toBe(false);
  });
  test("a choice matches by value or label and refuses anything else", () => {
    expect(coerce(q("onset"), "Suddenly").value).toBe("sudden");
    expect(coerce(q("onset"), "gradual").value).toBe("gradual");
    expect(coerce(q("onset"), "slowly").ok).toBe(false);
  });
  test("multi takes a list, and 'none' is exclusive", () => {
    expect(coerce(q("radiation"), "arm, jaw").value).toEqual(["arm", "jaw"]);
    expect(coerce(q("radiation"), ["arm", "none"]).value).toEqual(["none"]);
    expect(coerce(q("radiation"), "leg").ok).toBe(false);
  });
  test("a number must be a number inside the range", () => {
    expect(coerce(q("duration"), "3").value).toBe(3);
    expect(coerce(q("duration"), 2.5).value).toBe(2.5);
    expect(coerce(q("duration"), "9999").reason).toMatch(/between 0 and 720/);
    expect(coerce(q("duration"), "a while").ok).toBe(false);
    expect(coerce(q("duration"), "").ok).toBe(false);
  });
});

describe("applyAnswers", () => {
  test("accepts what is valid and reports what is not, without guessing", () => {
    const state = fresh();
    const out = applyAnswers(state, [{ questionId: "duration", value: "3" }, { questionId: "onset", value: "slowly" }, { questionId: "nope", value: "x" }]);
    expect(out.accepted).toEqual(["duration"]);
    expect(out.rejected.map((r) => r.id)).toEqual(["onset", "nope"]);
    expect(state.answers).toEqual({ duration: 3 });
  });

  test("a follow-up unlocked in the same narration is kept; one that does not apply is dropped", () => {
    const together = fresh();
    expect(applyAnswers(together, [{ questionId: "armSide", value: "yes" }, { questionId: "radiation", value: "arm" }]).rejected).toEqual([]);
    expect(together.answers).toEqual({ radiation: ["arm"], armSide: "yes" });

    const notApplicable = fresh();
    const out = applyAnswers(notApplicable, [{ questionId: "radiation", value: "jaw" }, { questionId: "armSide", value: "yes" }]);
    expect(out.rejected[0]).toMatchObject({ id: "armSide" });
    expect(notApplicable.answers).toEqual({ radiation: ["jaw"] });
  });

  test("a correction overwrites, and 'skip' clears the answer and stops asking", () => {
    const state = fresh();
    applyAnswers(state, [{ questionId: "onset", value: "sudden" }]);
    applyAnswers(state, [{ questionId: "onset", value: "gradual" }]);
    expect(state.answers.onset).toBe("gradual");
    applyAnswers(state, [{ questionId: "onset", value: "skip" }]);
    expect(state.answers.onset).toBeUndefined();
    expect(describeState(state).remaining.map((q) => q.id)).not.toContain("onset");
  });

  test("an object of answers is accepted as well as a list", () => {
    const state = fresh();
    applyAnswers(state, { duration: 4, now: "yes" });
    expect(state.answers).toEqual({ duration: 4, now: "yes" });
  });
});

describe("the tools", () => {
  const deps = () => ({ token: "t", show: vi.fn(), interview: { current: null } });
  beforeEach(() => {
    vi.clearAllMocks();
    listInterviews.mockResolvedValue({ interviews: [{ id: "chest-pain", complaint: "Chest pain" }] });
    getInterview.mockResolvedValue({ interview: tree });
  });

  test("start opens the interview, shows a card and hands the model every question", async () => {
    const d = deps();
    const out = await startInterview({ complaint: "chest pain" }, d);
    expect(out.questions).toHaveLength(5);
    expect(out.next.id).toBe("duration");
    expect(d.show).toHaveBeenCalledWith(expect.objectContaining({ kind: "interview", complaint: "Chest pain", answered: 0 }));
    expect(d.interview.current.id).toBe("chest-pain");
  });

  test("an unknown complaint lists what exists, and opens nothing", async () => {
    const d = deps();
    const out = await startInterview({ complaint: "toothache" }, d);
    expect(out.error).toMatch(/Available: Chest pain/);
    expect(d.interview.current).toBeNull();
  });

  test("answering with no interview open is an error", async () => {
    expect((await answerInterview({ answers: [] }, deps())).error).toMatch(/No interview is open/);
    expect((await finishInterview({}, deps())).error).toMatch(/No interview is open/);
  });

  test("answers move the interview on and say what comes next", async () => {
    const d = deps();
    await startInterview({ complaint: "chest pain" }, d);
    const out = await answerInterview({ answers: [{ questionId: "duration", value: "3" }, { questionId: "now", value: "yes" }] }, d);
    expect(out).toMatchObject({ accepted: ["duration", "now"], answered: 2, remaining: 2 });
    expect(out.next.id).toBe("onset");
    expect(d.show).toHaveBeenLastCalledWith(expect.objectContaining({ answered: 2, nextId: "onset" }));
  });

  test("finish needs an answer, then sends only the shown answers to the server's summary and passes on the red flags", async () => {
    const d = deps();
    await startInterview({ complaint: "chest pain" }, d);
    expect((await finishInterview({}, d)).error).toMatch(/Nothing has been answered/);
    await answerInterview({ answers: [{ questionId: "duration", value: "2" }, { questionId: "radiation", value: "jaw" }] }, d);
    summarizeInterview.mockResolvedValue({
      summary: { chiefComplaint: "Chest pain", symptoms: ["jaw pain"], symptomsText: "jaw pain", notes: "", redFlags: [{ id: "x", level: "emergency", message: "Possible heart attack" }], answered: 2, totalQuestions: 4 },
    });
    const out = await finishInterview({}, d);
    expect(summarizeInterview).toHaveBeenCalledWith("t", "chest-pain", { duration: 2, radiation: ["jaw"] });
    expect(out.redFlags).toEqual([{ level: "emergency", message: "Possible heart attack" }]);
    expect(d.show).toHaveBeenLastCalledWith(expect.objectContaining({ kind: "interview-summary" }));
  });
});
