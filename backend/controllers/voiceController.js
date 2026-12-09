const voiceTokenService = require("../services/voiceTokenService");
const voiceChatService = require("../services/voiceChatService");

const token = async (req, res, next) => {
  try {
    res.set("Cache-Control", "no-store");
    res.json(await voiceTokenService.createVoiceToken());
  } catch (error) {
    next(error);
  }
};

const config = (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({ provider: voiceChatService.provider() });
};

const chat = async (req, res, next) => {
  try {
    res.set("Cache-Control", "no-store");
    res.json(await voiceChatService.respond(req.body?.messages));
  } catch (error) {
    next(error);
  }
};

module.exports = { token, config, chat };
