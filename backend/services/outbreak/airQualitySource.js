// Air quality (Open-Meteo Air Quality API, public, no key): fine particles (PM2.5, PM10) over the last 7 days.
// Smog episodes in Pakistan's cities (Lahore, Islamabad, Karachi in winter) are followed by more lower respiratory
// infections: fine particles damage the airway lining and make pneumonia and bronchitis more likely. Like the weather,
// this is a risk signal, not case data, so it can raise those diseases to MEDIUM at most.
//
// Bands use the US EPA AQI breakpoints for 24-hour PM2.5 (2024 revision):
//   >= 55.5 ug/m3  "Unhealthy"                       -> high risk
//   >= 35.5 ug/m3  "Unhealthy for sensitive groups"  -> medium risk
// The WHO 24-hour guideline is 15 ug/m3; it is shown for reference.

const AIR_API = "https://air-quality-api.open-meteo.com/v1/air-quality";
const BANDS = { high: 55.5, medium: 35.5 };
const WHO_GUIDELINE_PM25 = 15;
const AIR_DISEASES = ["pneumonia", "bronchitis"];

/** Respiratory risk from the 7-day mean PM2.5: "high" | "medium" | "low". */
function airRisk({ pm25Mean }) {
  if (pm25Mean == null) return null;
  if (pm25Mean >= BANDS.high) return "high";
  if (pm25Mean >= BANDS.medium) return "medium";
  return "low";
}

const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const r1 = (x) => (x == null ? null : Math.round(x * 10) / 10);

async function fetchAirQuality(city, { fetchImpl = fetch } = {}) {
  const query = new URLSearchParams({
    latitude: String(city.lat),
    longitude: String(city.lon),
    hourly: "pm2_5,pm10,us_aqi",
    past_days: "7",
    forecast_days: "1",
    timezone: "Asia/Karachi",
  });
  const response = await fetchImpl(`${AIR_API}?${query}`, { signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`Air quality API responded with status ${response.status}`);
  const body = await response.json();
  const times = body?.hourly?.time || [];
  const pm25 = body?.hourly?.pm2_5 || [];
  const pm10 = body?.hourly?.pm10 || [];
  const aqi = body?.hourly?.us_aqi || [];

  // hourly values -> daily means, past days only (the forecast day is left out)
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });
  const byDay = new Map();
  times.forEach((t, i) => {
    const date = String(t).slice(0, 10);
    if (date >= today) return;
    const d = byDay.get(date) || { pm25: [], pm10: [], aqi: [] };
    if (typeof pm25[i] === "number") d.pm25.push(pm25[i]);
    if (typeof pm10[i] === "number") d.pm10.push(pm10[i]);
    if (typeof aqi[i] === "number") d.aqi.push(aqi[i]);
    byDay.set(date, d);
  });
  const daily = [...byDay.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .slice(-7)
    .map(([date, d]) => ({ date, pm25: r1(avg(d.pm25)), pm10: r1(avg(d.pm10)), aqiMax: d.aqi.length ? Math.max(...d.aqi) : null }));
  const pmDays = daily.filter((d) => d.pm25 != null);
  if (!pmDays.length) throw new Error("Air quality API returned no data");
  const pm25Mean = r1(avg(pmDays.map((d) => d.pm25)));
  const pm10Mean = r1(avg(daily.filter((d) => d.pm10 != null).map((d) => d.pm10)));
  const worst = pmDays.reduce((a, b) => (b.pm25 > a.pm25 ? b : a));
  return {
    pm25Mean, pm10Mean, worstDay: { date: worst.date, pm25: worst.pm25 }, days: pmDays.length,
    risk: airRisk({ pm25Mean }), diseases: AIR_DISEASES, daily, whoGuideline: WHO_GUIDELINE_PM25,
    lat: city.lat, lon: city.lon, api: "Open-Meteo Air Quality",
  };
}

module.exports = { fetchAirQuality, airRisk, AIR_DISEASES, BANDS };
