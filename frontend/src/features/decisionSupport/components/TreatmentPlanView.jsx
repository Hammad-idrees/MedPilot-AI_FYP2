import { ReviewBanner } from "./ReviewBanner";

const STATUS = {
  blocked: { label: "Blocked by safety check", chip: "bg-rose-700 text-white", edge: "border-rose-300" },
  caution: { label: "Use with caution", chip: "bg-amber-700 text-white", edge: "border-amber-300" },
  unchecked: { label: "Not fully checked", chip: "bg-slate-700 text-white", edge: "border-amber-300" },
  clear: { label: "No flag raised", chip: "bg-emerald-600 text-white", edge: "border-slate-200" },
};

// What the safety check could not look at: shown whatever else it found, so "no flag" is never read as "checked".
function NotChecked({ summary }) {
  const list = (value) => (Array.isArray(value) ? value : []);
  const unrecognised = list(summary?.unrecognised);
  const existing = list(summary?.unrecognisedExisting);
  const dose = list(summary?.doseUnchecked);
  const interactions = [...new Set(list(summary?.interactionUnchecked).map((entry) => entry.drug))];
  if (unrecognised.length + existing.length + dose.length + interactions.length === 0) return null;
  return (
    <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900" role="note">
      <p className="font-bold">Not checked</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-4">
        {unrecognised.length > 0 && <li>Not in the safety knowledge base, so no check was made: {unrecognised.join(", ")}</li>}
        {existing.length > 0 && <li>Current medicines not in the knowledge base: {existing.join(", ")}</li>}
        {dose.length > 0 && <li>Dose not checked: {dose.map((entry) => `${entry.drug} (${entry.reason})`).join("; ")}</li>}
        {interactions.length > 0 && <li>No interaction rules for: {interactions.join(", ")}</li>}
      </ul>
    </div>
  );
}

const SEVERITY_TEXT = { critical: "text-rose-700", warning: "text-amber-700", info: "text-slate-600" };
const LINE_LABEL = { first: "First line", alternative: "Alternative", "add-on": "Add-on" };

function Bullets({ title, items, tone = "text-slate-700" }) {
  if (!items?.length) return null;
  return (
    <section>
      <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{title}</h4>
      <ul className={`mt-1 list-disc space-y-0.5 pl-5 text-sm ${tone}`}>
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </section>
  );
}

// The AI's verdict on a regimen (way 1). The safety-check status above it always stays visible.
const VERDICT = {
  recommended: { label: "AI: recommended for this patient", cls: "bg-violet-600 text-white", ring: "ring-2 ring-violet-300" },
  alternative: { label: "AI: alternative", cls: "bg-violet-50 text-violet-800 ring-1 ring-inset ring-violet-200", ring: "" },
  avoid: { label: "AI: avoid", cls: "bg-rose-50 text-rose-800 ring-1 ring-inset ring-rose-200", ring: "" },
  not_needed: { label: "AI: not needed now", cls: "bg-slate-100 text-slate-600", ring: "" },
};

function Regimen({ regimen, verdict }) {
  const status = STATUS[regimen.status] || STATUS.clear;
  const flags = regimen.safety.flags;
  const ai = verdict ? VERDICT[verdict.verdict] : null;
  return (
    <article className={`rounded-xl border ${status.edge} bg-white p-4 ${ai?.ring ?? ""}`} aria-label={`${regimen.label}: ${status.label}`}>
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-sm font-bold text-slate-900">{regimen.label}</h4>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">{LINE_LABEL[regimen.line] ?? regimen.line}</span>
        <span className={`ml-auto rounded-full px-2 py-0.5 text-[11px] font-bold ${status.chip}`}>{status.label}</span>
      </div>
      {ai ? (
        <p className="mt-2 flex flex-wrap items-start gap-2 text-xs text-slate-700">
          <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${ai.cls}`}>{ai.label}</span>
          {verdict.reason ? <span className="pt-0.5">{verdict.reason}</span> : null}
        </p>
      ) : null}
      <p className="mt-1 text-xs text-slate-500">{regimen.when}</p>

      <ul className="mt-3 space-y-2">
        {regimen.drugs.map((drug) => (
          <li key={drug.drugName} className="rounded-lg bg-slate-50 px-3 py-2 text-sm">
            <span className="font-semibold text-slate-900">{drug.drugName}</span>{" "}
            <span className="text-slate-700">
              {drug.dose}, {drug.route.toLowerCase()}, {drug.frequency.toLowerCase()}
              {drug.duration ? `, ${drug.duration.toLowerCase()}` : ""}
            </span>
            {drug.note ? <p className="mt-0.5 text-xs text-slate-500">{drug.note}</p> : null}
          </li>
        ))}
      </ul>

      {flags.length > 0 ? (
        <div className="mt-3">
          <h5 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Safety check for this patient</h5>
          <ul className="mt-1 space-y-1">
            {flags.map((flag) => (
              <li key={flag.id} className={`text-sm ${SEVERITY_TEXT[flag.severity] ?? ""}`}>
                <span className="font-semibold capitalize">{flag.severity}:</span> {flag.message}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <NotChecked summary={regimen.safety?.summary} />

      {flags.length === 0 && regimen.status !== "unchecked" ? (
        <p className="mt-3 text-xs text-slate-500">
          The safety check raised no flag for this patient. That means nothing known to be wrong, not that it is proven safe.
        </p>
      ) : null}

      <Bullets title="Cautions" items={regimen.cautions} />
    </article>
  );
}

function PatientContext({ context }) {
  const crcl = context.renal?.crcl;
  const facts = [
    `${context.age} years, ${String(context.sex).toLowerCase()}`,
    context.allergies ? `Allergies: ${context.allergies}` : "No allergies recorded",
    context.currentMedications.length ? `Takes: ${context.currentMedications.join(", ")}` : "No current medicines recorded",
    context.chronicDiseases ? `Conditions: ${context.chronicDiseases}` : null,
    crcl != null ? `Creatinine clearance ${crcl} mL/min` : "No kidney function on record",
  ].filter(Boolean);
  return (
    <div className="rounded-xl border border-blue-100 bg-blue-50/60 px-4 py-3">
      <h4 className="text-[11px] font-bold uppercase tracking-wider text-blue-700">What the safety check used</h4>
      <p className="mt-1 text-sm text-slate-700">{facts.join(" · ")}</p>
    </div>
  );
}

const PREGNANCY_OPTIONS = [
  { value: "unknown", label: "Not stated" },
  { value: "no", label: "Not pregnant" },
  { value: "yes", label: "Pregnant" },
];

/** Asked for women of child-bearing age: the safety check can only apply pregnancy cautions when it is told. */
function PregnancyControl({ value, onChange }) {
  return (
    <label className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
      <span className="font-semibold">Pregnancy</span>
      <select className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-sm" value={value} onChange={(e) => onChange(e.target.value)}>
        {PREGNANCY_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

// A guideline a clinician approved in the guideline library says so, in place of the "not reviewed" banner.
function ReviewedLine({ reviewStatus }) {
  if (!reviewStatus?.reviewed) return null;
  return (
    <p className="flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800 ring-1 ring-inset ring-emerald-200">
      <span aria-hidden="true">✓</span>
      {reviewStatus.label}
      {reviewStatus.overdue ? <span className="font-semibold text-amber-700"> · re-review overdue</span> : null}
    </p>
  );
}

// For an AI suggestion (way 2): the referral the AI advised, and the drugs it would use that MedPilot cannot check.
function AiSuggestionExtras({ plan }) {
  return (
    <>
      {plan.referral ? (
        <div role="alert" className={`rounded-xl border px-4 py-3 text-sm ${plan.outpatientAppropriate ? "border-blue-200 bg-blue-50 text-blue-900" : "border-rose-200 bg-rose-50 text-rose-900"}`}>
          <p className="font-bold">{plan.outpatientAppropriate ? "When to refer" : "Refer: not for outpatient treatment alone"}</p>
          <p className="mt-0.5">{plan.referral}</p>
        </div>
      ) : null}
      {plan.notInFormulary?.length ? (
        <div role="note" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p className="font-bold">The AI would also consider (not in MedPilot&apos;s drug data, so not safety-checked)</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {plan.notInFormulary.map((d) => (
              <li key={d.drugName}>
                <span className="font-semibold">{d.drugName}</span>: {d.reason}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </>
  );
}

/**
 * Presentation only: a plan returned by POST /decision-support/patients/:id/treatment-plan, or an AI suggestion
 * of the same shape (plan.aiGenerated). `verdicts` (regimen id -> AI verdict) marks the AI's advice on each regimen.
 * `pregnancy` and `onPregnancyChange` let the doctor answer the pregnancy question when the plan asks for it.
 */
export function TreatmentPlanView({ plan, pregnancy = "unknown", onPregnancyChange, verdicts = null }) {
  if (!plan.matched) {
    return (
      <div className="space-y-3">
        <div role="alert" className={plan.withheld ? "rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-900" : "text-sm text-slate-700"}>
          {plan.withheld ? <span className="block text-[11px] font-bold uppercase tracking-wider">Guideline not shown: {plan.withheld.guideline.name}</span> : null}
          {plan.message}
        </div>
        {plan.withheld && plan.withheld.code === "PREGNANT" && onPregnancyChange ? <PregnancyControl value={pregnancy} onChange={onPregnancyChange} /> : null}
        <ReviewBanner reviewStatus={plan.reviewStatus} />
      </div>
    );
  }

  const { guideline } = plan;
  return (
    <div className="space-y-4">
      <ReviewBanner reviewStatus={plan.reviewStatus} />
      <ReviewedLine reviewStatus={plan.reviewStatus} />
      {plan.aiGenerated ? <AiSuggestionExtras plan={plan} /> : null}

      {plan.pregnancy?.askable && onPregnancyChange ? <PregnancyControl value={pregnancy} onChange={onPregnancyChange} /> : null}
      {plan.assumptions?.length ? (
        <div role="note" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <p className="font-bold">What this plan assumed</p>
          <ul className="mt-1 list-disc pl-5">
            {plan.assumptions.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </div>
      ) : null}

      <div>
        <h3 className="text-base font-bold text-slate-900">{guideline.name}</h3>
        <p className="mt-0.5 text-sm text-slate-600">{guideline.summary}</p>
        {plan.otherMatches?.length ? (
          <p className="mt-1 text-xs text-slate-500">Also matched: {plan.otherMatches.map((m) => m.name).join(", ")}</p>
        ) : null}
      </div>

      <PatientContext context={plan.patientContext} />

      <div className="space-y-3">
        {plan.regimens.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-300 px-4 py-3 text-sm text-slate-500">No regimen to show: see the referral and notes.</p>
        ) : null}
        {plan.regimens.map((regimen) => (
          <Regimen key={regimen.id} regimen={regimen} verdict={verdicts?.get(regimen.id)} />
        ))}
      </div>

      <Bullets title="Non-drug measures" items={guideline.nonDrug} />
      <Bullets title="Monitoring" items={guideline.monitoring} />
      <Bullets title="Red flags: escalate or refer" items={guideline.redFlags} tone="text-rose-800" />
      <p className="text-sm text-slate-700">
        <span className="font-semibold">Follow-up:</span> {guideline.followUp.interval}. {guideline.followUp.note}
      </p>

      <section>
        <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Sources</h4>
        <ul className="mt-1 space-y-0.5 text-xs text-slate-600">
          {guideline.sources.map((s) => (
            <li key={s.name}>
              {s.url ? (
                <a className="text-blue-700 underline" href={s.url} target="_blank" rel="noreferrer noopener">
                  {s.name}
                </a>
              ) : (
                s.name
              )}{" "}
              ({s.year})
            </li>
          ))}
        </ul>
      </section>

      <p className="text-xs text-slate-500">{plan.disclaimer}</p>
    </div>
  );
}
