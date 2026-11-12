const literatureService = require("../services/literatureService");

const search = async (req, res, next) => {
  try {
    res.json(await literatureService.search(req.query.q, { filter: req.query.filter, limit: req.query.limit }));
  } catch (error) {
    next(error);
  }
};

module.exports = { search };
