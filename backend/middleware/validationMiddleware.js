const { validationResult } = require("express-validator");
const logger = require("../utils/logger");

const validateRequest = (req, res, next) => {
  const errors = validationResult(req);

  if (errors.isEmpty()) {
    return next();
  }

  const formattedErrors = errors.array().map((error) => ({
    field: error.param,
    message: error.msg,
  }));

  logger.warn("Validation failed", {
    path: req.path,
    method: req.method,
    errors: formattedErrors,
  });

  return res.status(400).json({
    message: "Validation failed",
    errors: formattedErrors,
  });
};

module.exports = validateRequest;

