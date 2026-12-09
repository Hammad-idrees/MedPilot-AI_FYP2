// The cities the disease radar covers, with coordinates for the weather source and the names used in NIH Pakistan's
// weekly report (district / area) and in news searches. The clinic's own city comes from OUTBREAK_DEFAULT_CITY.

const CITIES = {
  islamabad: { name: "Islamabad", province: "Islamabad Capital Territory", nih: ["Islamabad", "ICT"], lat: 33.6844, lon: 73.0479 },
  rawalpindi: { name: "Rawalpindi", province: "Punjab", nih: ["Rawalpindi"], lat: 33.5651, lon: 73.0169 },
  lahore: { name: "Lahore", province: "Punjab", nih: ["Lahore"], lat: 31.5204, lon: 74.3587 },
  karachi: { name: "Karachi", province: "Sindh", nih: ["Karachi"], lat: 24.8607, lon: 67.0011 },
  peshawar: { name: "Peshawar", province: "Khyber Pakhtunkhwa", nih: ["Peshawar"], lat: 34.0151, lon: 71.5249 },
  quetta: { name: "Quetta", province: "Balochistan", nih: ["Quetta"], lat: 30.1798, lon: 66.975 },
  multan: { name: "Multan", province: "Punjab", nih: ["Multan"], lat: 30.1575, lon: 71.5249 },
  faisalabad: { name: "Faisalabad", province: "Punjab", nih: ["Faisalabad"], lat: 31.4504, lon: 73.135 },
  hyderabad: { name: "Hyderabad", province: "Sindh", nih: ["Hyderabad"], lat: 25.396, lon: 68.3578 },
  gilgit: { name: "Gilgit", province: "Gilgit-Baltistan", nih: ["Gilgit"], lat: 35.9208, lon: 74.3089 },
};

const cityKey = (value) => {
  const key = String(value || "").trim().toLowerCase();
  return CITIES[key] ? key : null;
};

const defaultCity = () => cityKey(process.env.OUTBREAK_DEFAULT_CITY) || "islamabad";

const listCities = () => Object.entries(CITIES).map(([key, c]) => ({ key, name: c.name, province: c.province }));

module.exports = { CITIES, cityKey, defaultCity, listCities };
