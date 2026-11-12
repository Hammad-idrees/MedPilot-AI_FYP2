const adminStatsService = require("../services/adminStatsService");

const getStats = async (req, res, next) => {
  try {
    const stats = await adminStatsService.getAdminStats();
    res.json({ stats });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getStats,
};

