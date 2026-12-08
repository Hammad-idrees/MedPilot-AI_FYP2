const voiceTokenService = require("../services/voiceTokenService");

const token = async (req, res, next) => {
  try {
    res.set("Cache-Control", "no-store");
    res.json(await voiceTokenService.createVoiceToken());
  } catch (error) {
    next(error);
  }
};

module.exports = { token };
