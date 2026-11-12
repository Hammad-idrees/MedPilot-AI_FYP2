const jwt = require("jsonwebtoken");
const { UnauthorizedError } = require("./errors");

const SECRET = process.env.JWT_SECRET;
const DEFAULT_EXPIRES_IN = "7d";

function sign(payload, options = {}) {
  if (!SECRET) {
    throw new Error("JWT_SECRET is not set in environment");
  }
  return jwt.sign(payload, SECRET, {
    expiresIn: options.expiresIn ?? DEFAULT_EXPIRES_IN,
    ...options,
  });
}

function verify(token) {
  if (!SECRET) {
    throw new Error("JWT_SECRET is not set in environment");
  }
  try {
    return jwt.verify(token, SECRET);
  } catch {
    throw new UnauthorizedError("Invalid or expired token");
  }
}

module.exports = { sign, verify };
