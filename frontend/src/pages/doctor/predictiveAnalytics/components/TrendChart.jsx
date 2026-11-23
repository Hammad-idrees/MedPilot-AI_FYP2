import { formatDate } from "./riskFormat";
import { HEIGHT, PAD, WIDTH, chartGeometry } from "./chartGeometry";

const round = (n) => Math.round(n * 10) / 10;

function textAlternative(label, unit, series, fit) {
  const first = series[0];
  const last = series[series.length - 1];
  return (
    `${label}: ${series.length} results from ${formatDate(first.date)} (${round(first.value)} ${unit}) to ${formatDate(last.date)} (${round(last.value)} ${unit}). ` +
    `Fitted line slope ${round(fit.slopePerYear)} ${unit} per year. Projection for ${formatDate(fit.projection.date)}: ${fit.projection.value} ${unit}, ` +
    `range ${fit.projection.valueRange[0]} to ${fit.projection.valueRange[1]}.`
  );
}

/**
 * Past results (dots), the fitted straight line (solid), and where it would go in a year (dashed, with a bar for the
 * range). The key under the chart and the table of values give the same information without the picture.
 */
export function TrendChart({ measure }) {
  const { series, fit, unit, label } = measure;
  if (!fit || series.length === 0) return null;
  const g = chartGeometry(measure);
  const titleId = `trend-${measure.key}-title`;

  return (
    <figure className="space-y-2">
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-labelledby={titleId} className="h-auto w-full text-slate-700">
        <title id={titleId}>{textAlternative(label, unit, series, fit)}</title>
        <line x1={PAD.left} y1={HEIGHT - PAD.bottom} x2={WIDTH - PAD.right} y2={HEIGHT - PAD.bottom} stroke="currentColor" strokeOpacity="0.25" />
        {g.thresholds.map((t) => (
          <g key={t.value}>
            <line x1={PAD.left} y1={t.y} x2={WIDTH - PAD.right} y2={t.y} stroke="currentColor" strokeOpacity="0.35" strokeDasharray="2 3" />
            <text x={WIDTH - PAD.right + 3} y={t.y + 3} fontSize="9" fill="currentColor">
              {t.value}
            </text>
          </g>
        ))}
        <line {...g.fitLine} stroke="#2563eb" strokeWidth="1.5" />
        <line {...g.projectionLine} stroke="#2563eb" strokeWidth="1.5" strokeDasharray="5 4" />
        <line x1={g.range.x} x2={g.range.x} y1={g.range.y1} y2={g.range.y2} stroke="#2563eb" strokeWidth="2" strokeOpacity="0.5" />
        {g.points.map((p) => (
          <circle key={`${p.date}-${p.value}`} cx={p.cx} cy={p.cy} r="3" fill="#0f172a" />
        ))}
        <text x={PAD.left - 4} y={PAD.top + 6} fontSize="9" textAnchor="end" fill="currentColor">
          {round(g.yMax)}
        </text>
        <text x={PAD.left - 4} y={HEIGHT - PAD.bottom} fontSize="9" textAnchor="end" fill="currentColor">
          {round(g.yMin)}
        </text>
        <text x={PAD.left} y={HEIGHT - 6} fontSize="9" fill="currentColor">
          {formatDate(fit.firstDate)}
        </text>
        <text x={WIDTH - PAD.right} y={HEIGHT - 6} fontSize="9" textAnchor="end" fill="currentColor">
          {formatDate(fit.projection.date)}
        </text>
      </svg>
      <figcaption className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-600">
        <span>● past result</span>
        <span>━ fitted line</span>
        <span>╌ if it continues for 12 months (bar: range)</span>
      </figcaption>
      <details className="text-[11px] text-slate-600">
        <summary className="cursor-pointer font-semibold text-blue-700">Show the values</summary>
        <table className="mt-1 w-full text-left">
          <caption className="sr-only">{`${label} results`}</caption>
          <thead>
            <tr>
              <th scope="col" className="pr-3 font-bold">
                Date
              </th>
              <th scope="col" className="font-bold">
                {`${label} (${unit})`}
              </th>
            </tr>
          </thead>
          <tbody>
            {series.map((p) => (
              <tr key={`${p.date}-${p.value}`}>
                <td className="pr-3">{formatDate(p.date)}</td>
                <td>{round(p.value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
