// Guided clinical interview logic: validates the answers to one question tree, applies its branching and
// red-flag rules, and returns the fields the diagnosis form needs. Pure functions over data/interviewTrees.js.
const { TREES, REVIEW_STATUS, getTree } = require("../data/interviewTrees");
const { NotFoundError, ValidationError } = require("./errors");

const LEVEL_ORDER = { emergency: 0, urgent: 1 };

function requireTree(id) {
  const tree = getTree(id);
  if (!tree) throw new NotFoundError("Unknown interview");
  return tree;
}

function describeInterviews() {
  return TREES.map((t) => ({ id: t.id, complaint: t.complaint, summary: t.summary, questionCount: t.questions.length }));
}

// What the browser needs to run the interview. The red-flag rules stay on the server.
function describeInterview(id) {
  const { redFlags: _ignored, ...tree } = requireTree(id);
  return { ...tree, reviewStatus: REVIEW_STATUS };
}

const matchesValue = (answer, wanted) => (Array.isArray(answer) ? answer.includes(wanted) : answer === wanted);

function conditionHolds(cond, answers) {
  const answer = answers[cond.q];
  if (answer === undefined) return false;
  if (cond.gte !== undefined) return typeof answer === "number" && answer >= cond.gte;
  if (cond.lte !== undefined) return typeof answer === "number" && answer <= cond.lte;
  if (cond.in) return cond.in.some((value) => matchesValue(answer, value));
  return matchesValue(answer, cond.is);
}

const isVisible = (question, answers) => !question.showIf || conditionHolds(question.showIf, answers);

function invalid(question, why) {
  return new ValidationError(`Invalid answer to "${question.id}": ${why}`);
}

// Returns the cleaned answer or throws. The answer's shape is checked against the question, never trusted.
function validateAnswer(question, value) {
  switch (question.type) {
    case "yesno":
      if (value !== "yes" && value !== "no") throw invalid(question, 'must be "yes" or "no"');
      return value;
    case "choice":
      if (typeof value !== "string" || !question.options.some((o) => o.value === value)) throw invalid(question, "not one of the options");
      return value;
    case "multi": {
      const allowed = new Set(question.options.map((o) => o.value));
      if (!Array.isArray(value) || value.length === 0 || value.some((v) => typeof v !== "string" || !allowed.has(v))) {
        throw invalid(question, "must be a list of the options");
      }
      const unique = [...new Set(value)];
      const noneOption = question.options.find((o) => o.none);
      if (noneOption && unique.includes(noneOption.value) && unique.length > 1) throw invalid(question, `"${noneOption.label}" cannot be combined with others`);
      return unique;
    }
    case "number":
      if (typeof value !== "number" || !Number.isFinite(value) || value < question.min || value > question.max) {
        throw invalid(question, `must be a number from ${question.min} to ${question.max}`);
      }
      return value;
    default:
      throw invalid(question, "unsupported question");
  }
}

// Validates every supplied answer, then keeps only those to questions that were actually shown.
function cleanAnswers(tree, raw) {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) throw new ValidationError("answers must be an object");
  const byId = new Map(tree.questions.map((q) => [q.id, q]));
  const validated = {};
  for (const key of Object.keys(raw)) {
    const question = byId.get(key);
    if (!question) throw new ValidationError(`Unknown question "${key}"`);
    validated[key] = validateAnswer(question, raw[key]);
  }

  const visible = {};
  for (const question of tree.questions) {
    if (validated[question.id] !== undefined && isVisible(question, visible)) visible[question.id] = validated[question.id];
  }
  return visible;
}

const singular = (unit, value) => (value === 1 && unit.endsWith("s") ? unit.slice(0, -1) : unit);

function chiefComplaint(tree, answers) {
  const duration = answers[tree.durationQuestion];
  if (duration === undefined) return tree.complaint;
  const question = tree.questions.find((q) => q.id === tree.durationQuestion);
  return `${tree.complaint} for ${duration} ${singular(question.unit, duration)}`;
}

function collect(tree, answers) {
  const symptoms = [];
  const negatives = [];
  const details = [];

  for (const question of tree.questions) {
    const answer = answers[question.id];
    if (answer === undefined) continue;

    if (question.type === "yesno") {
      const outcome = question[answer];
      if (answer === "yes" && outcome?.symptom) symptoms.push(outcome.symptom);
      if (answer === "no" && outcome?.negative) negatives.push(outcome.negative);
    } else if (question.type === "choice" || question.type === "multi") {
      const chosen = question.options.filter((o) => (Array.isArray(answer) ? answer.includes(o.value) : answer === o.value));
      chosen.forEach((o) => o.symptom && symptoms.push(o.symptom));
      chosen.forEach((o) => o.negative && negatives.push(o.negative));
      if (question.detail && question.type === "choice") details.push(`${question.detail}: ${chosen[0].label}`);
    } else if (question.type === "number" && question.detail && question.id !== tree.durationQuestion) {
      details.push(`${question.detail}: ${answer} ${question.unit}`);
    }
  }

  return { symptoms: [...new Set(symptoms)], negatives: [...new Set(negatives)], details };
}

function evaluateRedFlags(tree, answers) {
  return tree.redFlags
    .filter((rule) => (rule.all || []).every((c) => conditionHolds(c, answers)) && (!rule.any || rule.any.some((c) => conditionHolds(c, answers))))
    .map(({ id, level, message }) => ({ id, level, message }))
    .sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]);
}

function summarizeInterview(id, rawAnswers) {
  const tree = requireTree(id);
  const answers = cleanAnswers(tree, rawAnswers);
  const { symptoms, negatives, details } = collect(tree, answers);
  const redFlags = evaluateRedFlags(tree, answers);

  const notes = [
    details.length ? `Guided interview: ${details.join("; ")}.` : "",
    negatives.length ? `Denies: ${negatives.join(", ")}.` : "",
  ]
    .filter(Boolean)
    .join("\n");

  return {
    interviewId: tree.id,
    chiefComplaint: chiefComplaint(tree, answers),
    symptoms,
    symptomsText: symptoms.join(", "),
    notes,
    redFlags,
    hasEmergency: redFlags.some((f) => f.level === "emergency"),
    answered: Object.keys(answers).length,
    totalQuestions: tree.questions.length,
    reviewStatus: REVIEW_STATUS,
  };
}

module.exports = { describeInterviews, describeInterview, summarizeInterview, isVisible };
