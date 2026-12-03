const literatureService = require("../services/literatureService");
const literatureAnswerService = require("../services/literatureAnswerService");

const search = async (req, res, next) => {
  try {
    res.json(await literatureService.search(req.query.q, { filter: req.query.filter, limit: req.query.limit }));
  } catch (error) {
    next(error);
  }
};

// A cited answer from the literature library (StatPearls, PubMed when needed); only the question leaves the server.
const ask = async (req, res, next) => {
  try {
    res.json(await literatureAnswerService.answerQuestion(req.body.question, { allowPubmed: req.body.allowPubmed !== false }));
  } catch (error) {
    next(error);
  }
};

module.exports = { search, ask };
