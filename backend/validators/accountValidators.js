const { body } = require("express-validator");

/**
 * Doctor updates own profile: fullName, phoneNumber, optional password change.
 */
const doctorAccountUpdateValidator = [
  body("fullName")
    .optional()
    .trim()
    .notEmpty()
    .withMessage("Full name cannot be empty")
    .isLength({ max: 200 })
    .withMessage("Full name is too long"),
  body("phoneNumber")
    .optional()
    .trim()
    .notEmpty()
    .withMessage("Phone number cannot be empty")
    .isLength({ max: 50 })
    .withMessage("Phone number is too long"),
  body("newPassword")
    .optional()
    .isLength({ min: 8 })
    .withMessage("New password must be at least 8 characters"),
  body("currentPassword")
    .if(body("newPassword").exists().notEmpty())
    .trim()
    .notEmpty()
    .withMessage("Current password is required to change your password"),
];

module.exports = { doctorAccountUpdateValidator };
