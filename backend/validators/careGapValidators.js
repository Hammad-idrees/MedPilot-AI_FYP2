const { body } = require("express-validator");
const { patientScopedValidator } = require("./riskAssessmentValidators");
const { CARE_GAP_RULES } = require("../data/careGapRules");
const { localToday } = require("../utils/localDay");

const MAX_DUE_DAYS = 365 * 2;
const DAY_MS = 24 * 60 * 60 * 1000;
const RULE_IDS = CARE_GAP_RULES.map((rule) => rule.id);

const careGapFollowUpValidator = [
  ...patientScopedValidator,
  body("ruleId").isString().withMessage("ruleId must be text").bail().isIn(RULE_IDS).withMessage(`ruleId must be one of ${RULE_IDS.join(", ")}`),
  body("dueDate")
    .optional({ values: "null" })
    .isISO8601({ strict: true })
    .withMessage("dueDate must be an ISO date (YYYY-MM-DD)")
    .bail()
    .custom((value) => {
      const due = new Date(value).getTime();
      const today = localToday().getTime();
      if (due < today) throw new Error("dueDate cannot be in the past");
      if (due > today + MAX_DUE_DAYS * DAY_MS) throw new Error("dueDate is too far in the future");
      return true;
    }),
];

module.exports = { careGapValidators: { followUp: careGapFollowUpValidator, patientScoped: patientScopedValidator } };
