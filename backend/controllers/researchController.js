const researchExportService = require("../services/researchExportService");

const getDataset = async (req, res, next) => {
  try {
    res.json(await researchExportService.buildDataset(req.user));
  } catch (error) {
    next(error);
  }
};

module.exports = { getDataset };
