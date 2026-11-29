const { body, param } = require("express-validator");
const { profileChangesError } = require("../utils/riskProfile");

const MAX_INT = 2147483647;

const patientIdParam = param("patientId").isInt({ min: 1, max: MAX_INT }).withMessage("patientId must be a positive integer");

const profileBody = body().custom((value) => {
  const error = profileChangesError(value);
  if (error) throw new Error(error);
  return true;
});

const getProfileValidator = [patientIdParam];
const putProfileValidator = [patientIdParam, profileBody];

module.exports = { getProfileValidator, putProfileValidator };
