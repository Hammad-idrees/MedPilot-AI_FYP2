// Scales and shapes for the trend chart, kept apart from the component so they can be tested on their own.

export const WIDTH = 360;
export const HEIGHT = 140;
export const PAD = { left: 38, right: 46, top: 10, bottom: 22 };
const DAY_MS = 24 * 60 * 60 * 1000;
const DAYS_PER_YEAR = 365.25;

const time = (value) => new Date(value).getTime();

/** Scales for the chart and the points to draw, from one measure's series and fit. */
export function chartGeometry({ series, fit, thresholds = [] }) {
  const spanYears = (time(fit.lastDate) - time(fit.firstDate)) / DAY_MS / DAYS_PER_YEAR;
  const fittedAtFirst = fit.fittedAtLast - fit.slopePerYear * spanYears;
  const projection = fit.projection;

  const values = [...series.map((p) => p.value), fittedAtFirst, projection.value, ...projection.valueRange];
  const low = Math.min(...values);
  const high = Math.max(...values);
  const pad = (high - low || 1) * 0.1;
  const [yMin, yMax] = [low - pad, high + pad];

  const xStart = time(fit.firstDate);
  const xEnd = Math.max(time(projection.date), time(fit.lastDate));
  const x = (t) => PAD.left + ((t - xStart) / (xEnd - xStart || 1)) * (WIDTH - PAD.left - PAD.right);
  const y = (v) => PAD.top + (1 - (v - yMin) / (yMax - yMin || 1)) * (HEIGHT - PAD.top - PAD.bottom);

  return {
    yMin,
    yMax,
    points: series.map((p) => ({ cx: x(time(p.date)), cy: y(p.value), value: p.value, date: p.date })),
    fitLine: { x1: x(xStart), y1: y(fittedAtFirst), x2: x(time(fit.lastDate)), y2: y(fit.fittedAtLast) },
    projectionLine: { x1: x(time(fit.lastDate)), y1: y(fit.fittedAtLast), x2: x(time(projection.date)), y2: y(projection.value) },
    range: { x: x(time(projection.date)), y1: y(projection.valueRange[0]), y2: y(projection.valueRange[1]) },
    thresholds: thresholds.filter((t) => t.value > yMin && t.value < yMax).map((t) => ({ value: t.value, y: y(t.value) })),
  };
}
