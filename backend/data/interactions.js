const { INTERACTIONS } = require("./drugDatabase");

const ACE_INHIBITORS = ["lisinopril", "enalapril", "ramipril", "perindopril", "captopril", "quinapril"];
const ARBS = ["losartan", "valsartan", "candesartan", "irbesartan", "telmisartan", "olmesartan"];
const NSAIDS = ["ibuprofen", "diclofenac", "naproxen"];

const pairKey = (a, b) => [a, b].sort().join("|");

const crossProduct = (listA, listB, severity, msg) =>
  listA.flatMap((a) => listB.map((b) => ({ a, b, severity, msg: msg(a, b) })));

// The hand-written list covers only some members of each class. These rules are applied
// to every member so that, for example, perindopril + candesartan is not missed.
const CLASS_RULES = [
  ...crossProduct(ACE_INHIBITORS, ARBS, "critical", (a, b) => `${a} + ${b} - dual RAS blockade risks hyperkalaemia, hypotension and acute kidney injury; avoid the combination.`),
  ...crossProduct([...ACE_INHIBITORS, ...ARBS], ["spironolactone"], "critical", (a) => `${a} + spironolactone - serious hyperkalaemia risk; monitor potassium closely if the combination is unavoidable.`),
  ...crossProduct([...ACE_INHIBITORS, ...ARBS], NSAIDS, "warning", (a, b) => `${a} + ${b} - the NSAID reduces the antihypertensive effect and worsens renal function; paracetamol is preferred.`),
];

const explicit = new Set(INTERACTIONS.map(({ a, b }) => pairKey(a, b)));

// Explicit entries win over generated ones, so their wording and severity are kept.
const ALL_INTERACTIONS = [
  ...INTERACTIONS,
  ...CLASS_RULES.filter(({ a, b }) => !explicit.has(pairKey(a, b))),
];

module.exports = { ALL_INTERACTIONS };
