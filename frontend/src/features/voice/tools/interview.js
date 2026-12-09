// Voice-driven guided interview. The doctor narrates, the model turns what was clearly said into answers to the interview's own
// questions, and the app asks for the rest one question at a time. The question tree, the branching and the red-flag rules are the
// existing ones (features/interview, and the server's summary): the model never writes the summary or decides a warning sign.
import { getInterview, listInterviews, summarizeInterview } from "../../interview/services/interviewService";
import { answersToSend, toggleOption, visibleQuestions, withAnswer } from "../../interview/utils/flow";

const SKIP = "skip";
const norm = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Finds the interview the doctor meant ("chest pain", "shortness of breath") in the catalogue. */
export function pickInterview(list, wanted) {
  const q = norm(wanted);
  if (!q) return null;
  return (
    list.find((i) => norm(i.id) === q || norm(i.complaint) === q) ||
    list.find((i) => norm(i.complaint).includes(q) || q.includes(norm(i.complaint)) || norm(i.id).includes(q)) ||
    null
  );
}

const matchOption = (question, raw) => {
  const r = norm(raw);
  return question.options.find((o) => norm(o.value) === r) || question.options.find((o) => norm(o.label) === r) || null;
};

/** One spoken answer to the value the question stores, or the reason it was not accepted. */
export function coerce(question, raw) {
  switch (question.type) {
    case "yesno": {
      const r = norm(raw);
      if (["yes", "y", "true"].includes(r)) return { ok: true, value: "yes" };
      if (["no", "n", "false"].includes(r)) return { ok: true, value: "no" };
      return { ok: false, reason: "answer must be yes or no" };
    }
    case "choice": {
      const option = matchOption(question, raw);
      return option ? { ok: true, value: option.value } : { ok: false, reason: `answer must be one of: ${question.options.map((o) => o.value).join(", ")}` };
    }
    case "multi": {
      const parts = Array.isArray(raw) ? raw : String(raw ?? "").split(/[,;]/);
      const options = parts.map((p) => matchOption(question, p)).filter(Boolean);
      if (!options.length) return { ok: false, reason: `answer must be one or more of: ${question.options.map((o) => o.value).join(", ")}` };
      return { ok: true, value: options.reduce((current, o) => toggleOption(question, current, o.value), undefined) };
    }
    case "number": {
      const found = typeof raw === "number" ? raw : String(raw ?? "").match(/-?\d+(\.\d+)?/)?.[0]; // "3 hours" is 3; "a while" is no number
      const n = found === undefined ? NaN : Number(found);
      if (!Number.isFinite(n)) return { ok: false, reason: "answer must be a number" };
      if (n < question.min || n > question.max) return { ok: false, reason: `answer must be between ${question.min} and ${question.max} ${question.unit || ""}`.trim() };
      return { ok: true, value: n };
    }
    default:
      return { ok: false, reason: "unsupported question" };
  }
}

/** How an answer is shown on the card. */
export function label(question, value) {
  if (value === undefined) return null;
  if (question.type === "yesno") return value === "yes" ? "Yes" : "No";
  if (question.type === "number") return `${value} ${question.unit || ""}`.trim();
  const name = (v) => question.options.find((o) => o.value === v)?.label || v;
  return Array.isArray(value) ? value.map(name).join(", ") : name(value);
}

const modelQuestion = (q) => ({
  id: q.id,
  type: q.type,
  text: q.text,
  ...(q.options ? { options: q.options.map((o) => ({ value: o.value, label: o.label })) } : {}),
  ...(q.type === "number" ? { min: q.min, max: q.max, unit: q.unit } : {}),
  ...(q.showIf ? { onlyIf: q.showIf } : {}),
});

/** The card: every question that applies now, its answer, and which one comes next. */
export function describe(state) {
  const visible = visibleQuestions(state.tree.questions, state.answers);
  const rows = visible.map((q) => ({
    id: q.id,
    text: q.text,
    answer: label(q, state.answers[q.id]),
    skipped: state.skipped.has(q.id) && state.answers[q.id] === undefined,
  }));
  const remaining = visible.filter((q) => state.answers[q.id] === undefined && !state.skipped.has(q.id));
  return { rows, remaining, answered: visible.filter((q) => state.answers[q.id] !== undefined).length, total: visible.length };
}

const view = (state) => {
  const d = describe(state);
  return { kind: "interview", title: "Guided interview", complaint: state.tree.complaint, rows: d.rows, answered: d.answered, total: d.total, nextId: d.remaining[0]?.id ?? null };
};

/** Applies spoken answers. Anything it cannot accept is reported back so the model can ask again; nothing is guessed. */
export function applyAnswers(state, incoming) {
  const list = Array.isArray(incoming) ? incoming : Object.entries(incoming || {}).map(([questionId, value]) => ({ questionId, value }));
  const accepted = [];
  const rejected = [];
  for (const item of list) {
    const id = String(item?.questionId ?? item?.id ?? "");
    const question = state.tree.questions.find((q) => q.id === id);
    if (!question) {
      rejected.push({ id, reason: "there is no such question" });
      continue;
    }
    if (norm(item.value) === SKIP) {
      state.skipped.add(id);
      state.answers = withAnswer(state.answers, id, undefined);
      accepted.push(id);
      continue;
    }
    const result = coerce(question, item.value);
    if (!result.ok) {
      rejected.push({ id, reason: result.reason });
      continue;
    }
    state.skipped.delete(id);
    state.answers = withAnswer(state.answers, id, result.value);
    accepted.push(id);
  }
  // An answer to a question that does not apply (its parent answer says so) is dropped, not kept.
  const shown = new Set(visibleQuestions(state.tree.questions, state.answers).map((q) => q.id));
  for (const id of [...accepted]) {
    if (!shown.has(id)) {
      state.answers = withAnswer(state.answers, id, undefined);
      accepted.splice(accepted.indexOf(id), 1);
      rejected.push({ id, reason: "that question does not apply with the earlier answers" });
    }
  }
  return { accepted, rejected };
}

// ---- tool handlers ---------------------------------------------------------------------------------------------

export async function startInterview({ complaint }, { token, show, interview }) {
  const { interviews } = await listInterviews(token);
  const match = pickInterview(interviews || [], complaint);
  if (!match) return { error: `There is no interview for that complaint. Available: ${(interviews || []).map((i) => i.complaint).join(", ")}.` };
  const { interview: tree } = await getInterview(token, match.id);
  const state = { id: match.id, tree, answers: {}, skipped: new Set() };
  interview.current = state;
  show(view(state));
  const first = describe(state).remaining[0];
  return {
    complaint: tree.complaint,
    questions: tree.questions.map(modelQuestion),
    next: first ? modelQuestion(first) : null,
    note: "Fill answers only for what the doctor has clearly said, then ask the next question in plain words. Never guess an answer.",
  };
}

export async function answerInterview({ answers }, { show, interview }) {
  const state = interview.current;
  if (!state) return { error: "No interview is open. Start one first." };
  const { accepted, rejected } = applyAnswers(state, answers);
  show(view(state));
  const d = describe(state);
  return {
    accepted,
    rejected,
    answered: d.answered,
    remaining: d.remaining.length,
    next: d.remaining[0] ? modelQuestion(d.remaining[0]) : null,
    note: d.remaining.length ? "Ask the next question." : "Every question has an answer or was skipped. Offer to finish the interview.",
  };
}

export async function finishInterview(_args, { token, show, interview }) {
  const state = interview.current;
  if (!state) return { error: "No interview is open. Start one first." };
  const send = answersToSend(state.tree.questions, state.answers);
  if (!Object.keys(send).length) return { error: "Nothing has been answered yet. Ask at least one question first." };
  const { summary } = await summarizeInterview(token, state.id, send);
  show({ kind: "interview-summary", title: "Interview summary", summary });
  return {
    chiefComplaint: summary.chiefComplaint,
    symptoms: summary.symptoms,
    redFlags: summary.redFlags.map((f) => ({ level: f.level, message: f.message })),
    answered: summary.answered,
    totalQuestions: summary.totalQuestions,
    note: "Say any emergency red flag first. The doctor can use this in the diagnosis from the card.",
  };
}
