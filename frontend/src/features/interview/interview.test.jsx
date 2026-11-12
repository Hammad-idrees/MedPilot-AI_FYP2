import { describe, expect, test } from "vitest";
import { answersToSend, isShown, parseNumberInput, toggleOption, visibleQuestions, withAnswer } from "./utils/flow";

const questions = [
  { id: "character", type: "choice", options: [{ value: "pressure" }, { value: "pleuritic" }] },
  { id: "radiation", type: "multi", showIf: { q: "character", in: ["pressure"] }, options: [{ value: "arm" }, { value: "jaw" }, { value: "none", none: true }] },
  { id: "armSide", type: "yesno", showIf: { q: "radiation", is: "arm" } },
  { id: "severity", type: "number" },
];

describe("visibleQuestions", () => {
  test("shows only unconditional questions until their trigger is answered", () => {
    expect(visibleQuestions(questions, {}).map((q) => q.id)).toEqual(["character", "severity"]);
  });

  test("opens a branch when the earlier answer matches", () => {
    expect(visibleQuestions(questions, { character: "pressure" }).map((q) => q.id)).toEqual(["character", "radiation", "severity"]);
  });

  test("a multi answer containing the value opens a deeper branch", () => {
    expect(visibleQuestions(questions, { character: "pressure", radiation: ["arm", "jaw"] }).map((q) => q.id)).toEqual([
      "character",
      "radiation",
      "armSide",
      "severity",
    ]);
  });

  test("changing an early answer removes the whole branch below it", () => {
    const answers = { character: "pleuritic", radiation: ["arm"] };
    expect(visibleQuestions(questions, answers).map((q) => q.id)).toEqual(["character", "severity"]);
  });
});

describe("answersToSend", () => {
  test("drops answers to questions that are no longer shown", () => {
    const answers = { character: "pleuritic", radiation: ["arm"], armSide: "yes", severity: 4 };
    expect(answersToSend(questions, answers)).toEqual({ character: "pleuritic", severity: 4 });
  });
});

describe("isShown", () => {
  test("is true without a condition and false when the trigger is unanswered", () => {
    expect(isShown(questions[0], {})).toBe(true);
    expect(isShown(questions[1], {})).toBe(false);
  });
});

describe("toggleOption", () => {
  const radiation = questions[1];

  test("adds and removes options", () => {
    expect(toggleOption(radiation, undefined, "arm")).toEqual(["arm"]);
    expect(toggleOption(radiation, ["arm"], "jaw")).toEqual(["arm", "jaw"]);
    expect(toggleOption(radiation, ["arm", "jaw"], "arm")).toEqual(["jaw"]);
  });

  test("unticking the last option clears the answer", () => {
    expect(toggleOption(radiation, ["arm"], "arm")).toBeUndefined();
  });

  test("the none option excludes the others, in both directions", () => {
    expect(toggleOption(radiation, ["arm", "jaw"], "none")).toEqual(["none"]);
    expect(toggleOption(radiation, ["none"], "jaw")).toEqual(["jaw"]);
  });

  test("an unknown value changes nothing", () => {
    expect(toggleOption(radiation, ["arm"], "bogus")).toEqual(["arm"]);
    expect(toggleOption(radiation, undefined, "bogus")).toBeUndefined();
  });
});

describe("withAnswer and parseNumberInput", () => {
  test("sets and removes an answer without mutating the original", () => {
    const original = { a: 1 };
    const set = withAnswer(original, "b", 2);
    expect(set).toEqual({ a: 1, b: 2 });
    expect(original).toEqual({ a: 1 });
    expect(withAnswer(set, "a", undefined)).toEqual({ b: 2 });
  });

  test("empty or invalid number text is no answer", () => {
    expect(parseNumberInput("")).toBeUndefined();
    expect(parseNumberInput("abc")).toBeUndefined();
    expect(parseNumberInput(undefined)).toBeUndefined();
    expect(parseNumberInput("7.5")).toBe(7.5);
    expect(parseNumberInput("0")).toBe(0);
  });
});
