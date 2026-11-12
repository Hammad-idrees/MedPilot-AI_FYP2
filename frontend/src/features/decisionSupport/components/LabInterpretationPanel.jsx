import { BookMarked, Info, Microscope, TestTubes } from "lucide-react";
import { Alert } from "../../../components/ui/Alert";
import { getLabInterpretation } from "../services/decisionSupportService";
import { useRequest } from "../hooks/useRequest";
import { ReviewBanner } from "./ReviewBanner";
import { LabAiExplanation, OtherAbnormal, TrendCard } from "./LabInsights";
import { PRIORITY } from "./labResultMeta";
import { ResultRow } from "./labResultParts";

export function LabPatternCard({ pattern }) {
  const priority = PRIORITY[pattern.urgency] ?? PRIORITY.routine;
  const PriorityIcon = priority.icon;
  return (
    <article className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm" aria-label={`${priority.label}: ${pattern.title}`}>
      <span className={`absolute inset-y-0 left-0 w-1.5 ${priority.rail}`} aria-hidden="true" />
      <header className="flex flex-wrap items-center gap-3 border-b border-slate-100 py-4 pl-6 pr-5">
        <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${priority.chip}`}>
          <PriorityIcon size={13} aria-hidden="true" />
          {priority.label}
        </span>
        <h4 className="text-base font-semibold text-slate-900">{pattern.title}</h4>
      </header>

      <div className="grid gap-5 py-5 pl-6 pr-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div>
          <h5 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-slate-800">
            <TestTubes size={16} className="text-blue-600" aria-hidden="true" />
            Results behind this
          </h5>
          <ul className="space-y-2.5">
            {pattern.findings.map((f) => (
              <ResultRow key={f.testCode} f={f} />
            ))}
          </ul>
          {pattern.onlyOlderResults ? (
            <p className="mt-2 text-xs font-medium text-amber-700">These results are over 3 months old: repeat them before acting.</p>
          ) : null}
        </div>

        <div className="space-y-4">
          <div className="rounded-xl bg-blue-50/70 p-4 ring-1 ring-inset ring-blue-100">
            <h5 className="mb-1 flex items-center gap-1.5 text-sm font-semibold text-blue-900">
              <Info size={16} aria-hidden="true" />
              What this may mean
            </h5>
            <p className="text-sm leading-relaxed text-slate-700">{pattern.rationale}</p>
          </div>
          <div>
            <h5 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-slate-800">
              <Microscope size={16} className="text-blue-600" aria-hidden="true" />
              Suggested next tests
            </h5>
            <ol className="space-y-2">
              {pattern.suggestedTests.map((t, i) => (
                <li key={t} className="flex items-start gap-2.5 text-sm leading-snug text-slate-700">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-bold text-slate-600">{i + 1}</span>
                  <span>{t}</span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>

      <footer className="flex items-center gap-1.5 border-t border-slate-100 bg-slate-50/60 py-2.5 pl-6 pr-5 text-xs text-slate-500">
        <BookMarked size={13} aria-hidden="true" />
        Source: {pattern.basis}
      </footer>
    </article>
  );
}

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// The whole picture at a glance: how many tests, how many abnormal, and what the rules found.
function Summary({ data }) {
  const items = [...data.patterns, ...(data.trends ?? []).filter((t) => t.tone !== "improving")];
  const count = (u) => items.filter((p) => p.urgency === u).length;
  const chips = [
    ["urgent", count("urgent")],
    ["soon", count("soon")],
    ["routine", count("routine")],
  ].filter(([, n]) => n > 0);
  const facts = [
    data.testCount != null ? plural(data.testCount, "test") : null,
    data.abnormalCount != null ? `${data.abnormalCount} abnormal` : null,
    plural(data.patterns.length, "pattern"),
    plural((data.trends ?? []).length, "trend"),
  ].filter(Boolean);
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3">
      <span className="mr-1 text-sm text-slate-600">Latest results: {facts.join(" · ")}</span>
      {chips.map(([u, n]) => {
        const p = PRIORITY[u];
        const Icon = p.icon;
        return (
          <span key={u} className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${p.chip}`}>
            <Icon size={12} aria-hidden="true" />
            {n} · {p.label.toLowerCase()}
          </span>
        );
      })}
    </div>
  );
}

function SubHeading({ children }) {
  return <h4 className="pt-1 text-sm font-semibold uppercase tracking-wider text-slate-500">{children}</h4>;
}

/** What the patient's latest lab results suggest, and the tests that usually come next. Loads when shown. */
// showHeading: false when the page around it already gives the section its own heading.
export function LabInterpretationPanel({ patientId, showHeading = true }) {
  const { data, error, isLoading } = useRequest(patientId ? `labs|${patientId}` : null, (token) => getLabInterpretation(token, patientId));

  if (!patientId) return null;
  return (
    <section className="space-y-4" aria-label="Lab interpretation">
      {showHeading ? (
        <div>
          <h3 className="text-sm font-bold text-slate-900">Lab interpretation</h3>
          <p className="text-xs text-slate-500">Patterns in the latest results and the tests that usually come next.</p>
        </div>
      ) : null}

      {isLoading ? <p className="text-sm text-slate-500">Reading results…</p> : null}
      {error ? (
        <Alert tone="error" title="Could not interpret results">
          {error.message || "Request failed"}
        </Alert>
      ) : null}

      {data ? (
        data.resultCount === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-300 bg-white p-5 text-sm text-slate-500">No lab results are recorded for this patient.</p>
        ) : (
          <>
            <Summary data={data} />
            <LabAiExplanation patientId={patientId} />

            {data.trends?.length ? (
              <div className="space-y-3">
                <SubHeading>Trends over time</SubHeading>
                {data.trends.map((t) => (
                  <TrendCard key={t.id} trend={t} />
                ))}
              </div>
            ) : null}

            <div className="space-y-4">
              <SubHeading>Patterns in the latest results</SubHeading>
              {data.patterns.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-300 bg-white p-5 text-sm text-slate-500">
                  {data.otherAbnormal?.length
                    ? "No pattern rule matches the latest results. The abnormal results are listed below."
                    : "The latest results show no pattern that needs further tests."}
                </p>
              ) : (
                data.patterns.map((p) => <LabPatternCard key={p.id} pattern={p} />)
              )}
            </div>

            <OtherAbnormal results={data.otherAbnormal} />
            <ReviewBanner reviewStatus={data.reviewStatus}>{data.disclaimer}</ReviewBanner>
          </>
        )
      ) : null}
    </section>
  );
}
