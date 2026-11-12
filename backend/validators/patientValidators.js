const { body, param } = require("express-validator");

const createPatientValidator = [
  body("fullName").trim().notEmpty().withMessage("Full name is required"),
  body("dateOfBirth")
    .isISO8601({ strict: true })
    .withMessage("Date of birth must be a valid ISO date (YYYY-MM-DD)"),
  body("gender")
    .isIn(["MALE", "FEMALE", "OTHER"])
    .withMessage("Gender must be MALE, FEMALE, or OTHER"),
  body("phoneNumber").trim().notEmpty().withMessage("Phone number is required"),
  body("cnic").trim().notEmpty().withMessage("CNIC is required"),
  body("bloodGroup").trim().notEmpty().withMessage("Blood group is required"),
  body("weight")
    .optional({ values: "falsy" })
    .isFloat({ min: 0.1, max: 700 })
    .withMessage("Weight must be a number between 0.1 and 700 kg"),
  body("heightCm")
    .optional({ values: "falsy" })
    .isFloat({ min: 50, max: 260 })
    .withMessage("Height must be a number between 50 and 260 cm"),
  body("allergies")
    .optional()
    .isString()
    .withMessage("Allergies must be a string"),
  body("chronicDiseases")
    .optional()
    .isString()
    .withMessage("Chronic diseases must be a string"),
  body("currentMedications")
    .optional()
    .custom((val) => {
      // Accept either a string or an array of strings
      if (Array.isArray(val)) return val.every((v) => typeof v === "string");
      return typeof val === "string";
    })
    .withMessage("currentMedications must be a string or array of strings"),
];

const assignPatientValidator = [
  param("id").isInt().withMessage("Patient id must be an integer"),
  body("doctorId").isInt().withMessage("doctorId must be an integer"),
];

const deletePatientValidator = [
  param("id").isInt().withMessage("Patient id must be an integer"),
];

const updatePatientValidator = [
  param("id").isInt().withMessage("Patient id must be an integer"),
  body("fullName").trim().notEmpty().withMessage("Full name is required"),
  body("dateOfBirth")
    .isISO8601({ strict: true })
    .withMessage("Date of birth must be a valid ISO date (YYYY-MM-DD)"),
  body("gender")
    .isIn(["MALE", "FEMALE", "OTHER"])
    .withMessage("Gender must be MALE, FEMALE, or OTHER"),
  body("phoneNumber").trim().notEmpty().withMessage("Phone number is required"),
  body("cnic").trim().notEmpty().withMessage("CNIC is required"),
  body("bloodGroup").trim().notEmpty().withMessage("Blood group is required"),
  body("weight")
    .optional({ values: "falsy" })
    .isFloat({ min: 0.1, max: 700 })
    .withMessage("Weight must be a number between 0.1 and 700 kg"),
  body("heightCm")
    .optional({ values: "falsy" })
    .isFloat({ min: 50, max: 260 })
    .withMessage("Height must be a number between 50 and 260 cm"),
  body("allergies")
    .optional()
    .isString()
    .withMessage("Allergies must be a string"),
  body("chronicDiseases")
    .optional()
    .isString()
    .withMessage("Chronic diseases must be a string"),
  body("currentMedications")
    .optional()
    .custom((val) => {
      if (Array.isArray(val)) return val.every((v) => typeof v === "string");
      return typeof val === "string";
    })
    .withMessage("currentMedications must be a string or array of strings"),
];

module.exports = {
  createPatientValidator,
  assignPatientValidator,
  deletePatientValidator,
  updatePatientValidator,
};
