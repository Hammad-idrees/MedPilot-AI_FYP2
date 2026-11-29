const { body, param, query } = require("express-validator");

const adminUserIdParam = [param("id").isInt().withMessage("User id must be an integer")];

const listUsersValidator = [
  query("role")
    .optional()
    .isIn(["DOCTOR", "RECEPTIONIST", "LAB_ADMIN", "RESEARCHER", "STUDENT", "NURSE"])
    .withMessage("role must be DOCTOR, RECEPTIONIST, LAB_ADMIN, RESEARCHER, STUDENT or NURSE"),
];

const updateUserValidator = [
  ...adminUserIdParam,
  body("fullName").optional().trim().notEmpty().withMessage("fullName cannot be empty"),
  body("email").optional().isEmail().withMessage("Valid email is required").normalizeEmail(),
  body("password")
    .optional()
    .isLength({ min: 8 })
    .withMessage("Password must be at least 8 characters long"),
  body("phoneNumber").optional().trim().notEmpty().withMessage("phoneNumber cannot be empty"),
  body("hospital").optional().trim().notEmpty().withMessage("hospital cannot be empty"),

  // Doctor-only fields (ignored for receptionist users)
  body("specialization").optional().trim().notEmpty().withMessage("specialization cannot be empty"),
  body("licenceNumber").optional().trim().notEmpty().withMessage("licenceNumber cannot be empty"),
];

const setNurseDoctorsValidator = [
  ...adminUserIdParam,
  body("doctorIds").isArray({ min: 1, max: 50 }).withMessage("Choose at least one doctor"),
  body("doctorIds.*").isInt({ min: 1 }).withMessage("doctorIds must be user ids").toInt(),
];

const deleteUserValidator = [...adminUserIdParam];
const getUserValidator = [...adminUserIdParam];

module.exports = {
  listUsersValidator,
  getUserValidator,
  updateUserValidator,
  setNurseDoctorsValidator,
  deleteUserValidator,
};

