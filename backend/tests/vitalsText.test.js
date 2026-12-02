const { parseVitalsText } = require("../utils/vitalsText");

test.each([
  ["BP 90/60, HR 112, Temp 39.4, SpO2 91%, RR 28", { systolicBp: 90, diastolicBp: 60, heartRate: 112, temperatureC: 39.4, spo2: 91, respiratoryRate: 28 }],
  ["blood pressure: 120/80 pulse 88 temperature 102 F", { systolicBp: 120, diastolicBp: 80, heartRate: 88, temperatureC: 38.9 }],
  ["T 101°F, sats 95", { temperatureC: 38.3, spo2: 95 }],
  ["temp 38.5 C, respiratory rate 22", { temperatureC: 38.5, respiratoryRate: 22 }],
  ["130/85", { systolicBp: 130, diastolicBp: 85 }],
  ["O2 sat 89 %", { spo2: 89 }],
])("%s", (text, expected) => {
  expect(parseVitalsText(text)).toEqual(expected);
});

test("impossible or unreadable values are left out, never guessed", () => {
  expect(parseVitalsText("BP 60/90")).toEqual({}); // diastolic above systolic
  expect(parseVitalsText("HR 400, SpO2 150, temp 60 C")).toEqual({});
  expect(parseVitalsText("")).toEqual({});
  expect(parseVitalsText(null)).toEqual({});
  expect(parseVitalsText("patient looks unwell")).toEqual({});
});
