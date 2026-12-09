// Weather (Open-Meteo, public, no key): rain and temperature over the last two weeks. Aedes (dengue) and Anopheles
// (malaria) mosquitoes breed after rain at warm temperatures (roughly 20-32 C), so this gives a risk level for those
// two diseases even before cases are reported. It is a risk signal, not case data.

const OPEN_METEO = "https://api.open-meteo.com/v1/forecast";

/** Mosquito-borne risk from 14 days of weather: "high" | "medium" | "low". */
function mosquitoRisk({ rainMm, meanTempC }) {
  if (meanTempC == null || rainMm == null) return null;
  const warm = meanTempC >= 20 && meanTempC <= 33;
  if (!warm || meanTempC < 16) return "low";
  if (rainMm >= 50) return "high";
  if (rainMm >= 15) return "medium";
  return "low";
}

async function fetchWeather(city, { fetchImpl = fetch } = {}) {
  const query = new URLSearchParams({
    latitude: String(city.lat),
    longitude: String(city.lon),
    daily: "precipitation_sum,temperature_2m_mean",
    past_days: "14",
    forecast_days: "1",
    timezone: "Asia/Karachi",
  });
  const response = await fetchImpl(`${OPEN_METEO}?${query}`, { signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`Weather API responded with status ${response.status}`);
  const body = await response.json();
  const rawRain = (body?.daily?.precipitation_sum || []).slice(0, 14);
  const rawTemp = (body?.daily?.temperature_2m_mean || []).slice(0, 14);
  const dates = (body?.daily?.time || []).slice(0, 14);
  const rain = rawRain.filter((v) => typeof v === "number");
  const temp = rawTemp.filter((v) => typeof v === "number");
  if (!rain.length || !temp.length) throw new Error("Weather API returned no data");
  const rainMm = Math.round(rain.reduce((a, b) => a + b, 0) * 10) / 10;
  const meanTempC = Math.round((temp.reduce((a, b) => a + b, 0) / temp.length) * 10) / 10;
  const risk = mosquitoRisk({ rainMm, meanTempC });
  // the days behind the totals, for the radar page
  const daily = dates.map((date, i) => ({
    date: String(date).slice(0, 10),
    rainMm: typeof rawRain[i] === "number" ? rawRain[i] : null,
    tempC: typeof rawTemp[i] === "number" ? rawTemp[i] : null,
  }));
  return { rainMm, meanTempC, days: rain.length, risk, diseases: ["dengue", "malaria"], daily, lat: city.lat, lon: city.lon, api: "Open-Meteo" };
}

module.exports = { fetchWeather, mosquitoRisk };
