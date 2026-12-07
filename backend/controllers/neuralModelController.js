const { predictNeuralDiagnosis, predictNeuralRisk } = require("../services/neuralModelService");

// 503 with a plain message when the engine or the saved model is unavailable: the client shows degraded mode, never a made-up score.
const respond = (res, result) =>
  result.available ? res.json({ result: result.data }) : res.status(503).json({ available: false, message: result.reason });

const neuralDiagnosis = async (req, res, next) => {
  try {
    const { age, sex, initialComplaint, answers } = req.body;
    respond(res, await predictNeuralDiagnosis({ age, sex, initialComplaint, answers }));
  } catch (error) {
    next(error);
  }
};

const neuralRisk = async (req, res, next) => {
  try {
    respond(res, await predictNeuralRisk(req.body));
  } catch (error) {
    next(error);
  }
};

module.exports = { neuralDiagnosis, neuralRisk };
