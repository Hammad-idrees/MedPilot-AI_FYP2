const userService = require("../services/userService");

const listDoctors = async (req, res, next) => {
  try {
    const doctors = await userService.listDoctors();
    res.json({ doctors });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  listDoctors,
};

