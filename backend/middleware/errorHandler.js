const logger = require("../utils/logger");
const { AppError, ConflictError, InternalServerError } = require("../utils/errors");

// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  let error = err instanceof AppError ? err : null;

  // Prisma unique constraint error → 409 conflict (clean message)
  if (!error && err?.code === "P2002") {
    const target = Array.isArray(err?.meta?.target)
      ? err.meta.target.join(", ")
      : String(err?.meta?.target || "");

    if (target.includes("licenceNumber")) {
      error = new ConflictError("Licence number is already in use");
    } else if (target.includes("email")) {
      error = new ConflictError("An account with this email already exists");
    } else if (target.includes("cnic")) {
      error = new ConflictError("A patient with this CNIC already exists");
    } else {
      error = new ConflictError("Unique constraint violation");
    }
  }

  if (!error) error = new InternalServerError();

  logger.error("Request failed", {
    message: err.message,
    stack: err.stack,
    path: req.path,
    method: req.method,
  });

  res.status(error.statusCode).json({
    ...(error.details || {}),
    message: error.message,
  });
};

module.exports = errorHandler;

