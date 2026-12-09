const { getRadar, getHistory, refreshCity, radarEnabled, claudeAllowedNow } = require("../services/outbreak/outbreakService");
const { cityKey, listCities, defaultCity } = require("../services/outbreak/cities");
const { AppError } = require("../utils/errors");

const cities = async (req, res) => {
  res.json({ cities: listCities(), defaultCity: defaultCity(), enabled: radarEnabled() });
};

// The disease radar for one city (latest snapshot; a day-old one is refreshed in the background).
const radar = async (req, res, next) => {
  try {
    res.json(await getRadar(req.params.city));
  } catch (error) {
    next(error);
  }
};

// The city's radar day by day (last 6 weeks) for the trend chart.
const history = async (req, res, next) => {
  try {
    res.json(await getHistory(req.params.city));
  } catch (error) {
    next(error);
  }
};

// A doctor's refresh: gathers every source now (up to a minute). With { claude: false } only the free sources refresh
// (no cost). Otherwise Claude web search (paid) runs only when the city's last Claude run is at least 12 hours old; if not,
// only the free sources refresh and the response says when Claude can run.
const refresh = async (req, res, next) => {
  try {
    const key = cityKey(req.params.city);
    if (!key) throw new AppError("Unknown city", 400);
    if (!radarEnabled()) throw new AppError("The disease radar is switched off (OUTBREAK_RADAR=0).", 409);
    const wantsClaude = req.body?.claude !== false;
    const claude = wantsClaude ? await claudeAllowedNow(key) : { allowed: false, freeOnly: true, reason: "Free sources refreshed (Claude search not requested, no cost)" };
    await refreshCity(key, {}, { withClaude: claude.allowed });
    res.json({ ...(await getRadar(key)), claudeRun: claude });
  } catch (error) {
    next(error);
  }
};

module.exports = { cities, radar, history, refresh };
