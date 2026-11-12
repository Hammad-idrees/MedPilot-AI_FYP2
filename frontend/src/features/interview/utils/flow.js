// Branching rules for the guided interview. They mirror utils/interview.js on the server, which is the
// authority: it re-checks every answer and ignores answers to questions that were not shown.

const matches = (answer, wanted) => (Array.isArray(answer) ? answer.includes(wanted) : answer === wanted);

export function isShown(question, answers) {
  const cond = question.showIf;
  if (!cond) return true;
  const answer = answers[cond.q];
  if (answer === undefined) return false;
  return cond.in ? cond.in.some((value) => matches(answer, value)) : matches(answer, cond.is);
}

// The questions to ask now, in order. A question that depends on an earlier question that is itself hidden
// stays hidden, so changing an early answer cleanly removes the branch below it.
export function visibleQuestions(questions, answers) {
  const reachable = {};
  const shown = [];
  for (const question of questions) {
    if (!isShown(question, reachable)) continue;
    shown.push(question);
    if (answers[question.id] !== undefined) reachable[question.id] = answers[question.id];
  }
  return shown;
}

// Only answers to questions that are currently shown, which is what is sent to the server.
export function answersToSend(questions, answers) {
  const shownIds = new Set(visibleQuestions(questions, answers).map((q) => q.id));
  return Object.fromEntries(Object.entries(answers).filter(([id]) => shownIds.has(id)));
}

// Tick or untick one option of a multiple-choice question. "None" is exclusive: choosing it clears the others
// and choosing anything else clears it. Unticking the last option removes the answer.
export function toggleOption(question, current, value) {
  const list = Array.isArray(current) ? current : [];
  const option = question.options.find((o) => o.value === value);
  if (!option) return list.length ? list : undefined;

  let next;
  if (list.includes(value)) next = list.filter((v) => v !== value);
  else if (option.none) next = [value];
  else next = [...list.filter((v) => !question.options.find((o) => o.value === v)?.none), value];
  return next.length ? next : undefined;
}

export function withAnswer(answers, id, value) {
  const next = { ...answers };
  if (value === undefined) delete next[id];
  else next[id] = value;
  return next;
}

// "" and NaN from an empty or half-typed number box mean "no answer".
export function parseNumberInput(text) {
  if (text === "" || text === null || text === undefined) return undefined;
  const value = Number(text);
  return Number.isFinite(value) ? value : undefined;
}
