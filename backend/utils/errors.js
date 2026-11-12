class AppError extends Error {
  constructor(message, statusCode, isOperational = true, details = undefined) {
    super(message);
    this.statusCode = statusCode;
    this.isOperational = isOperational;
    this.details = details;
  }
}

class ValidationError extends AppError {
  constructor(message = "Validation failed") {
    super(message, 400);
  }
}

class ConflictError extends AppError {
  constructor(message = "Resource conflict", details = undefined) {
    super(message, 409, true, details);
  }
}

class ForbiddenError extends AppError {
  constructor(message = "Access denied") {
    super(message, 403);
  }
}

class NotFoundError extends AppError {
  constructor(message = "Resource not found") {
    super(message, 404);
  }
}

class UnauthorizedError extends AppError {
  constructor(message = "Unauthorized") {
    super(message, 401);
  }
}

class InternalServerError extends AppError {
  constructor(message = "Something went wrong") {
    super(message, 500, false);
  }
}

module.exports = {
  AppError,
  ValidationError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  InternalServerError,
};

