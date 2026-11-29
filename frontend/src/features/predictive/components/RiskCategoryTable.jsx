const LABEL = { high: "High", medium: "Medium", low: "Low", unknown: "Could not be assessed", never_assessed: "Never assessed" };
const MARK = { high: "▲", medium: "◆", low: "●", unknown: "?", never_assessed: "–" };
const BAR_WIDTH = 160;

// A table with a small bar beside each number. The bar repeats the number and is hidden from assistive technology; a hidden
// (too small) count is said in words and drawn as a dashed empty box.
export function RiskCategoryTable({ cells }) {
  const largest = Math.max(1, ...cells.map((c) => c.count ?? 0));
  return (
    <table className="w-full text-left text-xs text-slate-700">
      <caption className="sr-only">Number of patients by latest risk category</caption>
      <thead>
        <tr className="text-slate-500">
          <th scope="col" className="py-1 pr-3 font-bold">Category</th>
          <th scope="col" className="py-1 pr-3 font-bold">Patients</th>
          <th scope="col" className="py-1 font-bold"><span className="sr-only">Bar</span></th>
        </tr>
      </thead>
      <tbody>
        {cells.map((cell) => (
          <tr key={cell.category} className="border-t border-slate-100">
            <th scope="row" className="py-1.5 pr-3 font-semibold">
              <span aria-hidden="true" className="mr-1.5">{MARK[cell.category]}</span>
              {LABEL[cell.category]}
            </th>
            <td className="py-1.5 pr-3 font-bold">{cell.suppressed ? "hidden (fewer than 5)" : cell.count}</td>
            <td className="py-1.5">
              <svg width={BAR_WIDTH} height="10" viewBox={`0 0 ${BAR_WIDTH} 10`} aria-hidden="true" focusable="false" className="text-slate-700">
                <rect x="0.5" y="0.5" width={BAR_WIDTH - 1} height="9" fill="none" stroke="currentColor" strokeOpacity="0.4" strokeDasharray={cell.suppressed ? "3 2" : undefined} />
                {cell.suppressed ? null : <rect x="0.5" y="0.5" width={((BAR_WIDTH - 1) * cell.count) / largest} height="9" fill="currentColor" fillOpacity="0.75" />}
              </svg>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
