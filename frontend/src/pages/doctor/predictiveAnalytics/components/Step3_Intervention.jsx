import { CategoryBadge, Panel } from "./riskUi";
import { bySeverity, formatDate, percent } from "./riskFormat";

function History({ history, currentId }) {
  if (history.isLoading && !history.data) return <div className="h-16 animate-pulse rounded-xl bg-slate-100" />;
  const rows = history.data?.assessments || [];
  if (rows.length === 0) return <p className="text-sm text-slate-500">No earlier assessments.</p>;

  return (
    <ol className="space-y-2">
      {rows.map((row) => (
        <li key={row.id} className={`rounded-xl border px-4 py-2.5 ${row.id === currentId ? "border-blue-300 bg-blue-50/50" : "border-slate-200"}`}>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-700">
              {formatDate(row.createdAt)}
              {row.id === currentId ? <span className="ml-2 font-medium text-blue-700">this assessment</span> : null}
            </span>
            <CategoryBadge category={row.topCategory} />
          </div>
          <p className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">
            {row.conditions.map((c) => (
              <span key={c.key}>
                {c.label}: <b className="text-slate-700">{c.probability != null ? percent(c.probability) : c.category}</b>
              </span>
            ))}
          </p>
        </li>
      ))}
    </ol>
  );
}

export function Step3_Intervention({ assessment, patient, history, onBack, onNewAssessment }) {
  const actionable = [...assessment.conditions].filter((c) => c.interventions.length > 0).sort(bySeverity);

  return (
    <div className="space-y-5">
      <Panel
        title={`Suggested next steps for ${patient?.fullName ?? "this patient"}`}
        action={
          <button type="button" onClick={() => window.print()} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50">
            Print
          </button>
        }
      >
        {actionable.length === 0 ? (
          <p className="text-sm text-slate-500">No condition could be assessed, so there is nothing to suggest.</p>
        ) : (
          <div className="space-y-5">
            {actionable.map((condition) => (
              <section key={condition.key}>
                <h4 className="mb-2 flex items-center gap-2 text-sm font-bold text-slate-900">
                  {condition.label} <CategoryBadge category={condition.category} />
                </h4>
                <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
                  {condition.interventions.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
        <p className="mt-5 rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-600">
          These are prompts drawn from common guideline advice, not orders. {assessment.disclaimer}
        </p>
      </Panel>

      <Panel title="Assessment history">
        <History history={history} currentId={assessment.id} />
      </Panel>

      <div className="flex items-center justify-between pt-1">
        <button type="button" onClick={onBack} className="rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50">
          Back
        </button>
        <button type="button" onClick={onNewAssessment} className="rounded-xl bg-blue-600 px-6 py-2.5 text-sm font-bold text-white shadow-md shadow-blue-200 hover:bg-blue-700">
          New assessment
        </button>
      </div>
    </div>
  );
}
