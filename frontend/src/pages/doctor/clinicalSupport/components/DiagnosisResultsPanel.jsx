import { useState } from "react";
import { Link } from "react-router-dom";
import { BarChart3, BookOpenCheck, Bot, ClipboardList, FileBadge, FlaskConical, LayoutDashboard, ListFilter, Quote, Sparkles, Stethoscope } from "lucide-react";
import { Alert } from "../../../../components/ui/Alert";
import { AiExplanationPanel } from "./AiExplanationPanel";
import { DifferentialList } from "./DifferentialList";
import { EvidenceReviewPanel } from "./EvidenceReviewPanel";
import { NarrowingSection } from "./NarrowingSection";
import { LikelihoodLegend } from "./LikelihoodLegend";
import { ModelCardDialog } from "./ModelCardDialog";
import { ReportSection } from "./ReportSection";
import { StatisticalModelSection } from "./StatisticalModelSection";
import { StatsStrip } from "./StatsStrip";
import { UrgentFlagsCard } from "./UrgentFlagsCard";
import { InvestigationsCard, ManagementCard } from "./WorkupCard";
import { formatProbability, isModelResult } from "./constants";
import { ExplainabilityPanel } from "../../../../features/decisionSupport/components/ExplainabilityPanel";
import { LabInterpretationPanel } from "../../../../features/decisionSupport/components/LabInterpretationPanel";
import { FollowUpAction } from "../../../../features/alerts/components/FollowUpAction";

// "claude-sonnet-5-5" -> "Claude Sonnet 5.5"; the older external engine has no model name.
function modelLabel(support) {
  if (isModelResult(support)) return support.statisticalModel?.engine === "v2" ? "MedPilot Diagnosis 2.0" : "MedPilot statistical model";
  if (support.source !== "anthropic" || !support.model) return "External diagnosis model";
  const words = support.model.split("-");
  const version = [];
  while (words.length && /^\d+$/.test(words[words.length - 1])) version.unshift(words.pop());
  const name = words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  return version.length ? `${name} ${version.join(".")}` : name;
}

const timeFmt = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function StepBadge({ children, muted = false }) {
  return (
    <span
      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
        muted ? "bg-slate-200 text-slate-500" : "bg-blue-600 text-white"
      }`}
    >
      {children}
    </span>
  );
}

function EmptyState() {
  return (
    <section className="flex items-center gap-4 rounded-2xl border-2 border-dashed border-slate-200 bg-white/60 px-6 py-6">
      <StepBadge muted>2</StepBadge>
      <div>
        <h2 className="text-base font-semibold text-slate-500">Diagnosis report</h2>
        <p className="mt-0.5 text-sm text-slate-500">
          Run the diagnosis above. The ranked diagnoses with their probabilities, red flags, investigations and management plan will appear here.
        </p>
      </div>
    </section>
  );
}

function LoadingState() {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-sm" aria-busy="true">
      <div className="flex items-center gap-3 border-b border-slate-100 px-6 py-4">
        <StepBadge>2</StepBadge>
        <div>
          <h2 className="text-base font-semibold text-slate-900">Preparing the diagnosis report…</h2>
          <p className="text-xs text-slate-500">Matching the symptoms and computing the probabilities. This usually takes a few seconds.</p>
        </div>
        <svg className="ml-auto h-5 w-5 shrink-0 animate-spin text-blue-500" fill="none" viewBox="0 0 24 24" aria-hidden="true">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
        </svg>
      </div>
      <div className="space-y-4 px-6 py-6">
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-16 animate-pulse rounded-xl bg-slate-100" />
          ))}
        </div>
        {[0, 1, 2].map((i) => (
          <div key={i} className="animate-pulse rounded-xl border border-slate-200 p-4">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-full bg-slate-200" />
              <div className="flex-1 space-y-2">
                <div className="h-3 w-1/2 rounded bg-slate-200" />
                <div className="h-1.5 w-full rounded-full bg-slate-100" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function SaveButton({ onSave, saving, saved }) {
  return (
    <button
      type="button"
      onClick={onSave}
      disabled={saving || saved}
      className={[
        "inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold shadow-sm transition",
        saved
          ? "cursor-default bg-emerald-100 text-emerald-700"
          : saving
            ? "cursor-not-allowed bg-slate-200 text-slate-500"
            : "bg-blue-600 text-white hover:bg-blue-700 active:scale-[0.98]",
      ].join(" ")}
    >
      {saved ? "Saved to record" : saving ? "Saving…" : "Save Report"}
    </button>
  );
}

function PrescribeLink({ patientId }) {
  const to = patientId ? `/doctor/medication-safety?patient=${encodeURIComponent(patientId)}` : "/doctor/medication-safety";
  return (
    <Link
      to={to}
      className="inline-flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-100"
    >
      Prescribe with safety checks
      <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
      </svg>
    </Link>
  );
}

function ModelNotices({ model }) {
  if (!model) return null;
  if (!model.available) {
    return (
      <Alert tone="warning" title="The statistical model is unavailable">
        {model.reason} You can still add an AI explanation below.
      </Alert>
    );
  }
  if (model.status === "insufficient_symptoms") {
    return (
      <Alert tone="info" title="Not enough symptoms for a probability">
        {model.message}
      </Alert>
    );
  }
  if (model.abstained) {
    return (
      <>
        {model.engineFallback ? <Alert tone="info" title="First model used">{model.engineFallback}</Alert> : null}
        <Alert tone="warning" title="Uncertain case">
          {model.message}
        </Alert>
      </>
    );
  }
  return model.engineFallback ? <Alert tone="info" title="First model used">{model.engineFallback}</Alert> : null;
}

// Step 2 of the page: the answer as a structured report, full width, one numbered section at a time.
export function DiagnosisResultsPanel({
  running,
  error,
  support,
  patientId,
  patientName,
  onSave,
  saving,
  saved,
  savedReportId,
  saveError,
  aiStatus,
  aiExplanation,
  aiLoading,
  aiError,
  onRunAi,
  answers = {},
  onAnswer,
  onClearAnswers,
  evidenceReview,
  evidenceLoading,
  evidenceError,
  onRunEvidenceReview,
}) {
  const [cardOpen, setCardOpen] = useState(false);
  if (running) return <LoadingState />;
  if (error) {
    return (
      <Alert tone="error" title="Diagnosis failed">
        {error.message || "Request failed"}
      </Alert>
    );
  }
  if (!support) return <EmptyState />;

  const fromModel = isModelResult(support);
  const model = support.statisticalModel;
  const differentials = support.differentials || [];
  const hasWorkup = Boolean(support.investigations?.length || support.treatmentGuidance || support.followUp);
  const v2 = fromModel && model?.available && model.engine === "v2" && differentials.length;

  // The report's sections in order; those with nothing to show are left out and the rest are numbered.
  const sections = [
    differentials.length && {
      key: "summary", icon: LayoutDashboard, title: "Summary", short: "Summary",
      description: fromModel
        ? "The most likely diagnosis with its probability from the statistical model, and how urgent it is."
        : "The most likely diagnosis, how urgent it is, and the AI's overall assessment.",
      body: (
        <>
          <StatsStrip support={support} />
          {support.explanation ? (
            <figure className="relative rounded-xl border border-slate-200 bg-slate-50/60 px-5 py-4">
              <Quote size={24} className="absolute right-4 top-3 text-slate-200" aria-hidden="true" />
              <figcaption className="text-xs font-semibold uppercase tracking-wide text-slate-500">Overall assessment</figcaption>
              <p className="mt-1.5 max-w-4xl text-[15px] leading-relaxed text-slate-700">{support.explanation}</p>
            </figure>
          ) : null}
        </>
      ),
    },
    fromModel && model?.available && {
      key: "model", icon: BarChart3, title: "Statistical model", short: "Probabilities",
      description: "The most likely diseases, the symptoms the model understood, and every lab result and vital sign it was given.",
      body: <StatisticalModelSection model={model} />,
    },
    v2 && {
      key: "narrowing", icon: ListFilter, title: "Narrowing it down", short: "Narrowing it down",
      description: "How sure the model is, the question that would narrow the diagnosis most, and serious diseases to rule out.",
      body: <NarrowingSection model={model} answers={answers} onAnswer={onAnswer} onClearAnswers={onClearAnswers} busy={running} />,
    },
    (differentials.length || !fromModel) && {
      key: "differentials", icon: Stethoscope, title: "Differential diagnoses", short: "Differentials",
      description: fromModel
        ? "Most likely first. Open a diagnosis for what raised or lowered it, the tests that confirm it, its red flags and a guideline treatment plan."
        : "Most likely first. Open a diagnosis for its reasoning, the findings for and against, tests and a guideline treatment plan.",
      body: (
        <>
          {differentials.some((d) => d.likelihood) ? <LikelihoodLegend /> : null}
          <DifferentialList differentials={differentials} patientId={patientId} />
        </>
      ),
    },
    hasWorkup && {
      key: "workup", icon: ClipboardList, title: "Investigations and management", short: "Tests & management",
      description: "The overall test plan and what to do while the diagnosis is confirmed.",
      body: (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <InvestigationsCard investigations={support.investigations} />
          <ManagementCard treatmentGuidance={support.treatmentGuidance} followUp={support.followUp} />
        </div>
      ),
    },
    v2 && {
      key: "evidence", icon: BookOpenCheck, title: "Evidence review (optional)", short: "Evidence review",
      description: "MedGemma's review of the result, grounded in StatPearls and checked sentence by sentence.",
      body: <EvidenceReviewPanel review={evidenceReview} isLoading={evidenceLoading} error={evidenceError} onRun={onRunEvidenceReview} />,
    },
    fromModel && {
      key: "ai", icon: Sparkles, title: "AI explanation (optional)", short: "AI explanation",
      description: "A written second opinion from an AI, compared with the model's result.",
      body: <AiExplanationPanel status={aiStatus} explanation={aiExplanation} isLoading={aiLoading} error={aiError} onRun={onRunAi} />,
    },
    {
      key: "labs", icon: FlaskConical, title: "Lab interpretation", short: "Lab interpretation",
      description: "What the patient's latest recorded results suggest, why, and which tests usually come next. Worked out by fixed rules, not by the AI.",
      body: <LabInterpretationPanel patientId={patientId} showHeading={false} />,
    },
  ].filter(Boolean);

  const top = differentials[0];
  const flags = support.urgentFlags?.length || 0;

  return (
    <article className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-50/70 shadow-sm" aria-labelledby="diagnosis-report-heading">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white px-6 py-4">
        <div className="flex items-center gap-3">
          <StepBadge>2</StepBadge>
          <div>
            <h2 id="diagnosis-report-heading" className="text-lg font-semibold text-slate-900">
              Diagnosis report
            </h2>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
              {[patientName, support.generatedAt ? timeFmt.format(new Date(support.generatedAt)) : null].filter(Boolean).join(" · ")}
              {fromModel ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 font-medium text-blue-700 ring-1 ring-inset ring-blue-200">
                  <BarChart3 size={12} aria-hidden="true" />
                  {modelLabel(support)}
                  {support.model ? <span className="font-mono text-[10px] text-blue-500">{support.model}</span> : null}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 font-medium text-violet-700 ring-1 ring-inset ring-violet-200">
                  <Bot size={12} aria-hidden="true" />
                  {modelLabel(support)}
                </span>
              )}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {fromModel ? (
            <button
              type="button"
              onClick={() => setCardOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <FileBadge size={16} aria-hidden="true" />
              Model card
            </button>
          ) : null}
          <PrescribeLink patientId={patientId} />
          {differentials.length ? <SaveButton onSave={onSave} saving={saving} saved={saved} /> : null}
        </div>
      </header>
      {fromModel ? <ModelCardDialog open={cardOpen} onClose={() => setCardOpen(false)} /> : null}

      <div className="grid gap-6 p-4 md:p-6 lg:grid-cols-[13.5rem_minmax(0,1fr)]">
        {/* Section menu: the answer at a glance and a jump to each section (large screens) */}
        <aside className="hidden lg:block">
          <div className="sticky top-6 space-y-3">
            {top ? (
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Most likely</p>
                <p className="mt-0.5 text-sm font-bold leading-snug text-slate-900">{top.diagnosis}</p>
                {top.probability != null ? (
                  <p className="text-xs tabular-nums text-blue-700">{formatProbability(top.probability)} probability</p>
                ) : null}
                <p className={`mt-2 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${flags ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700"}`}>
                  {flags ? `${flags} red flag${flags === 1 ? "" : "s"}` : "No red flags"}
                </p>
              </div>
            ) : null}
            <nav aria-label="Report sections" className="rounded-xl border border-slate-200 bg-white p-2 shadow-sm">
              <ul className="space-y-0.5">
                {sections.map((sec, i) => {
                  const Icon = sec.icon;
                  return (
                    <li key={sec.key}>
                      <a
                        href={`#report-${sec.key}`}
                        onClick={(e) => {
                          e.preventDefault();
                          document.getElementById(`report-${sec.key}`)?.scrollIntoView?.({ behavior: "smooth", block: "start" });
                        }}
                        className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px] font-medium text-slate-600 transition hover:bg-blue-50 hover:text-blue-700"
                      >
                        <Icon size={14} className="shrink-0 text-slate-400" aria-hidden="true" />
                        <span className="w-4 text-[11px] tabular-nums text-slate-400">{i + 1}</span>
                        {sec.short}
                      </a>
                    </li>
                  );
                })}
              </ul>
            </nav>
          </div>
        </aside>

        <div className="min-w-0 space-y-5">
          {saveError ? (
            <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700">{saveError}</p>
          ) : null}
          {saved && savedReportId ? (
            <FollowUpAction
              patient={{ id: Number(patientId), fullName: patientName }}
              source={{ sourceType: "diagnosis", sourceId: savedReportId }}
              initialTask={differentials[0]?.diagnosis ? `Follow up: ${differentials[0].diagnosis}` : ""}
            />
          ) : null}

          <UrgentFlagsCard flags={support.urgentFlags} />
          {fromModel ? <ModelNotices model={model} /> : null}

          {sections.map((sec, i) => (
            <ReportSection key={sec.key} anchor={`report-${sec.key}`} number={i + 1} icon={sec.icon} title={sec.title} description={sec.description}>
              {sec.body}
            </ReportSection>
          ))}

          <ExplainabilityPanel explainability={support.explainability} />

          {support.contentReview && !support.contentReview.reviewed ? (
            <p className="text-xs text-amber-800">Disease information and lab rules: {support.contentReview.label.toLowerCase()}.</p>
          ) : null}
          {support.disclaimer ? (
            <p className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-500">{support.disclaimer}</p>
          ) : null}
        </div>
      </div>
    </article>
  );
}
