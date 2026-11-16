// Reads the vital signs a doctor types in the diagnosis form ("BP 90/60, HR 112, Temp 102 F, SpO2 91%, RR 28") into
// numbers. Anything that cannot be read, or is outside a physiological range, is left out rather than guessed.

const RANGES = {
  systolicBp: [40, 300],
  diastolicBp: [20, 200],
  heartRate: [20, 250],
  temperatureC: [25, 45],
  spo2: [40, 100],
  respiratoryRate: [4, 80],
};

const inRange = (field, value) => Number.isFinite(value) && value >= RANGES[field][0] && value <= RANGES[field][1];

function parseVitalsText(text) {
  const s = String(text || "").toLowerCase().replace(/[°º]/g, " ");
  const out = {};

  const bp = /(?:\b(?:bp|b\.p\.|blood pressure)\s*[:=-]?\s*)?\b(\d{2,3})\s*\/\s*(\d{2,3})\b/.exec(s);
  if (bp) {
    const [sys, dia] = [Number(bp[1]), Number(bp[2])];
    if (inRange("systolicBp", sys) && inRange("diastolicBp", dia) && sys > dia) Object.assign(out, { systolicBp: sys, diastolicBp: dia });
  }

  const hr = /\b(?:hr|pulse|heart rate|p\.r\.|pr)\s*[:=-]?\s*(\d{2,3})\b/.exec(s);
  if (hr && inRange("heartRate", Number(hr[1]))) out.heartRate = Number(hr[1]);

  const temp = /\b(?:temp(?:erature)?|t)\s*[:=-]?\s*(\d{2,3}(?:\.\d+)?)\s*([cf])?\b/.exec(s);
  if (temp) {
    let value = Number(temp[1]);
    // a Fahrenheit reading is common in Pakistan; above 45 it cannot be Celsius
    if (temp[2] === "f" || value > 45) value = ((value - 32) * 5) / 9;
    value = Math.round(value * 10) / 10;
    if (inRange("temperatureC", value)) out.temperatureC = value;
  }

  const spo2 = /\b(?:spo2|sp02|spo 2|o2 sat(?:uration)?|sats?|oxygen saturation|saturation)\s*[:=-]?\s*(\d{2,3})\s*%?/.exec(s);
  if (spo2 && inRange("spo2", Number(spo2[1]))) out.spo2 = Number(spo2[1]);

  const rr = /\b(?:rr|resp(?:iratory)? rate|respirations?|r\.r\.)\s*[:=-]?\s*(\d{1,2})\b/.exec(s);
  if (rr && inRange("respiratoryRate", Number(rr[1]))) out.respiratoryRate = Number(rr[1]);

  return out;
}

module.exports = { parseVitalsText, VITAL_RANGES: RANGES };
