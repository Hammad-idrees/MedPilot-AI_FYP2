const { body } = require("express-validator");

const loginValidator = [
  body("email").isEmail().withMessage("Valid email is required").normalizeEmail(),
  body("password")
    .isString()
    .isLength({ min: 1, max: 200 })
    .withMessage("Password is required"),
];

const refreshValidator = [
  body("refreshToken")
    .isString()
    .isLength({ min: 20, max: 200 })
    .withMessage("Refresh token is required"),
];

const commonFields = [
  body("fullName").trim().notEmpty().withMessage("Full name is required"),
  body("email")
    .isEmail()
    .withMessage("Valid email is required")
    .normalizeEmail(),
  body("password")
    .isLength({ min: 8, max: 200 })
    .withMessage("Password must be between 8 and 200 characters long"),
  body("phoneNumber")
    .trim()
    .notEmpty()
    .withMessage("Phone number is required"),
  body("hospital")
    .trim()
    .notEmpty()
    .withMessage("Hospital/clinic name is required"),
];

// Used when system admin creates a doctor
const doctorCreateValidator = [
  ...commonFields,
  body("specialization")
    .trim()
    .notEmpty()
    .withMessage("Specialization is required"),
  body("licenceNumber")
    .trim()
    .notEmpty()
    .withMessage("Licence number is required"),
];

// Used when system admin creates a receptionist
const receptionistCreateValidator = [...commonFields];

// Used when system admin creates a lab administrator, researcher or student
const STAFF_ROLES = ["LAB_ADMIN", "RESEARCHER", "STUDENT"];
const staffCreateValidator = [
  ...commonFields,
  body("role").isIn(STAFF_ROLES).withMessage(`role must be one of ${STAFF_ROLES.join(", ")}`),
];

module.exports = {
  STAFF_ROLES,
  staffCreateValidator,
  refreshValidator,
  loginValidator,
  doctorCreateValidator,
  receptionistCreateValidator,
};

