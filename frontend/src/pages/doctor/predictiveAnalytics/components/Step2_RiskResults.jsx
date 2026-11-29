import { useState } from "react";
import { CategoryBadge, DriverBars, Panel, ScoreBar } from "./riskUi";
import { CATEGORY_META, bySeverity, formatDate } from "./riskFormat";
import { FollowUpAction } from "../../../../features/alerts/components/FollowUpAction";
import { WhatIfPanel } from "./WhatIfPanel";
import { PublishedScoresPanel } from "./PublishedScoresPanel";
import { CrossCheck, EstimatedInputs, IntervalLine } from "./ModelUncertainty";
import { LocalAdjustmentBadge, ThresholdsLine } from "./LocalAdjustment";

function GuidelineBox({ guideline }) {
  if (!guideline) return null;
  return (
    <div className={`rounded-xl border bg-slate-50 px-4 py-3 ${CATEGORY_META[guideline.category].border}`}>
      <p className="flex items-center justify-between gap-2 text-xs font-bold text-slate-800">
        <span>{guideline.status}</span>
        <span className="text-[10px] font-semibold text-slate-500">{guideline.basis}</span>
      </p>
      <p className="mt-1 text-xs text-slate-600">{guideline.detail}</p>
      {guideline.measuredOn && (
        <p className={`mt-1 text-[11px] font-semibold ${guideline.stale ? "text-amber-700" : "text-slate-500"}`}>
          Measured {formatDate(guideline.measuredOn)}
          {guideline.stale ? " — more than a year old, consider repeating it" : ""}
        </p>
      )}
    </div>
  );
}

function ModelNotes({ ml }) {
  const [open, setOpen] = useState(false);
  if (ml?.status !== "ok") return null;

  return (
    <div className="space-y-2 text-xs text-slate-500">
      {ml.applicabilityNotes?.map((note) => (
        <p key={note} className="rounded-lg bg-amber-50 px-3 py-2 font-semibold text-amber-800">
          {note}
        </p>
      ))}
      <EstimatedInputs ml={ml} />
      {ml.outOfRange.length > 0 && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 font-semibold text-amber-800">
          Outside the range the model was trained on:{" "}
          {ml.outOfRange.map((o) => `${o.feature} ${o.value} (training ${o.trainingRange[0]}-${o.trainingRange[1]})`).join("; ")}.
        </p>
      )}
      <button type="button" onClick={() => setOpen((v) => !v)} className="font-semibold text-blue-700 hover:underline" aria-expanded={open}>
        {open ? "Hide" : "About"} this model
      </button>
      {open && (
        <div className="space-y-2 rounded-lg bg-slate-50 px-3 py-2">
          <p>
            {ml.model.type.replace("_", " ")} trained on {ml.model.trainedOn} ({ml.model.rows} patients); cross-validated AUC {ml.model.cvAuc}.
          </p>
        </div>
      )}
    </div>
  );
}

function ConditionCard({ condition }) {
  const { ml, guideline } = condition;
  const scored = ml?.status === "ok";

  return (
    <article className={`space-y-4 rounded-2xl border bg-white p-5 shadow-sm ${CATEGORY_META[condition.category].border}`} aria-label={condition.label}>
      <header className="flex items-center justify-between gap-3">
        <h3 className="text-base font-extrabold text-slate-900">{condition.label}</h3>
        <CategoryBadge category={condition.category} />
      </header>

      {scored && <ScoreBar probability={ml.probability} prevalence={ml.prevalence} category={condition.mlCategory} />}
      {scored && <IntervalLine ml={ml} />}
      {scored && <LocalAdjustmentBadge condition={condition} />}
      {scored && <ThresholdsLine condition={condition} />}
      {ml && !scored && <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-600">Model not run: {ml.message}</p>}

      <p className="text-sm text-slate-700">{condition.summary}</p>

      {scored && (
        <div className="space-y-1.5">
          <DriverBars drivers={ml.drivers} />
          <p className="text-[10px] text-slate-500">Compared with {ml.model.driversComparedWith}.</p>
        </div>
      )}
      <GuidelineBox guideline={guideline} />
      <CrossCheck ml={ml} />
      <ModelNotes ml={ml} />
    </article>
  );
}

export function Step2_RiskResults({ assessment, patient, onBack, onNext }) {
  const conditions = [...assessment.conditions].sort(bySeverity);
  const highest = conditions.find((c) => c.category === "high") ?? conditions[0];

  return (
    <div className="space-y-5">
      <div className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-white px-5 py-4 shadow-sm ${CATEGORY_META[assessment.topCategory].border}`}>
        <div>
          <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Highest category across conditions</p>
          <p className="mt-1 text-sm text-slate-600">
            {assessment.mlAvailable ? `Model version ${assessment.modelVersion}` : "Guideline results only"}
          </p>
        </div>
        <CategoryBadge category={assessment.topCategory} />
      </div>

      {!assessment.mlAvailable && (
        <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-5 py-3 text-sm font-semibold text-amber-800">
          The model service could not be used ({assessment.mlError}). Only guideline-based results are shown. Conditions only the
          model can judge are marked as not assessed.
        </p>
      )}

      {conditions.length === 0 ? (
        <Panel>
          <p className="text-sm text-slate-600">There is not enough data to assess any condition. Add vitals and lab results, or enter values in the previous step.</p>
        </Panel>
      ) : (
        <>
          <p className="text-xs text-slate-600">
            <b>Model score:</b> how closely this patient&apos;s measurements match those of patients who have the condition.{" "}
            <b>Published scores:</b> results of published equations and checklists, calculated from recorded values. Where a period is shown (for example 10-year), the figure is a forecast over that period.
          </p>
          <div className="grid gap-4 md:grid-cols-2">
            {conditions.map((condition) => (
              <ConditionCard key={condition.key} condition={condition} />
            ))}
          </div>
        </>
      )}

      <PublishedScoresPanel scores={assessment.publishedScores} />

      {assessment.patientId ? <WhatIfPanel patientId={assessment.patientId} currentValues={assessment.inputs?.features ?? {}} /> : null}

      <FollowUpAction
        patient={patient ?? { id: assessment.patientId }}
        source={{ sourceType: "risk", sourceId: assessment.id }}
        initialTask={highest ? `Review ${highest.label} risk` : ""}
      />

      <div className="flex items-center justify-between pt-1">
        <button type="button" onClick={onBack} className="rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50">
          Back
        </button>
        <button type="button" onClick={onNext} className="rounded-xl bg-blue-600 px-6 py-2.5 text-sm font-bold text-white shadow-md shadow-blue-200 hover:bg-blue-700">
          Suggested actions
        </button>
      </div>
    </div>
  );
}
