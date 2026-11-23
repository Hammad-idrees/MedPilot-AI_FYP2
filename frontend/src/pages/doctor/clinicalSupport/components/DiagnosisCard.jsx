import { useState } from "react";
import { BookOpen, CalendarClock, CheckCircle2, ChevronDown, Circle, CircleHelp, FlaskConical, Gauge, Lightbulb, ShieldAlert, Siren, XCircle } from "lucide-react";
import { TreatmentPlanPanel } from "../../../../features/decisionSupport/components/TreatmentPlanPanel";
import { literaturePath, diagnosisSearchQuery } from "../../../../features/literature/utils/queries";
import { ConfidenceMeter, SeverityBadge, UrgencyChip } from "./ClinicalBadges";
import { URGENCY_META } from "./constants";

function EvidencePanel({ icon: Icon, title, items, tone }) {
  const tones = {
    for: { box: "bg-emerald-50/60 ring-emerald-100", icon: "text-emerald-600", title: "text-emerald-800" },
    against: { box: "bg-rose-50/60 ring-rose-100", icon: "text-rose-500", title: "text-rose-800" },
  }[tone];
  return (
    <div className={`rounded-xl p-4 ring-1 ring-inset ${tones.box}`}>
      <h5 className={`mb-2 flex items-center gap-1.5 text-sm font-semibold ${tones.title}`}>
        <Icon size={16} className={tones.icon} aria-hidden="true" />
        {title}
      </h5>
      <ul className="space-y-1.5">
        {items.map((item, i) => (
          <li key={i} className="flex items-start gap-2 text-sm leading-snug text-slate-700">
            <span className={`mt-1.75 h-1.5 w-1.5 shrink-0 rounded-full ${tone === "for" ? "bg-emerald-500" : "bg-rose-400"}`} aria-hidden="true" />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const MET_ICON = {
  true: { Icon: CheckCircle2, cls: "text-rose-600", label: "present" },
  false: { Icon: Circle, cls: "text-slate-300", label: "absent" },
  null: { Icon: CircleHelp, cls: "text-slate-400", label: "not checked" },
};

function SeverityPanel({ severity, diagnosis }) {
  if (!severity) return null;
  const tone = { danger: "bg-rose-50 ring-rose-200", warning: "bg-amber-50 ring-amber-200", ok: "bg-emerald-50/60 ring-emerald-100" }[severity.tone];
  // the criteria that were met first, then the ones that were not, then the ones that could not be checked
  const order = (x) => (x.met === true ? 0 : x.met === false ? 1 : 2);
  const criteria = [...severity.criteria].sort((a, b) => order(a) - order(b));
  return (
    <div className={`rounded-xl p-4 ring-1 ring-inset ${tone}`}>
      <h5 className="mb-2 flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-800">
        <Gauge size={16} className="text-slate-600" aria-hidden="true" />
        Severity if this is {diagnosis.toLowerCase()}
        <SeverityBadge severity={severity} />
        {severity.score ? (
          <span className="text-xs font-medium text-slate-600">
            {severity.score.name} {severity.score.value}/{severity.score.max}
            {severity.score.incomplete ? " (some items not available)" : ""}
          </span>
        ) : null}
      </h5>
      {severity.phase ? <p className="mb-1 text-sm font-medium text-slate-700">{severity.phase}</p> : null}
      {severity.note ? <p className="mb-2 text-sm text-slate-700">{severity.note}</p> : null}
      <ul className="grid gap-x-6 gap-y-1 md:grid-cols-2" aria-label={`Severity criteria for ${diagnosis}`}>
        {criteria.map((x) => {
          const meta = MET_ICON[String(x.met)];
          return (
            <li key={x.text} className={`flex items-start gap-2 text-sm ${x.met ? "font-medium text-slate-900" : "text-slate-600"}`}>
              <meta.Icon size={15} className={`mt-0.5 shrink-0 ${meta.cls}`} aria-label={meta.label} />
              <span>{x.text}</span>
            </li>
          );
        })}
      </ul>
      {severity.notChecked?.length ? (
        <p className="mt-2 text-xs text-slate-500">Not checked (not entered): {severity.notChecked.join("; ")}.</p>
      ) : null}
      <p className="mt-1 text-[11px] text-slate-400">Criteria: {severity.source}. Not yet clinically reviewed.</p>
    </div>
  );
}

export function DiagnosisCard({ d, index, patientId }) {
  const urgency = URGENCY_META[d.urgency] || URGENCY_META.routine;
  const [open, setOpen] = useState(index === 0);
  const rank = d.rank ?? index + 1;
  // A dangerous diagnosis that is not the most likely one: the kind a busy doctor must still rule out.
  const cantMiss = rank > 1 && d.urgency === "emergency";

  return (
    <div className={`relative overflow-hidden rounded-2xl border bg-white transition-shadow ${open ? "border-slate-300 shadow-md" : "border-slate-200 shadow-sm hover:shadow-md"}`}>
      <span className={`absolute inset-y-0 left-0 w-1.5 ${urgency.rail}`} aria-hidden="true" />

      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-start gap-4 py-4 pl-6 pr-5 text-left">
        <span
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-base font-bold ${
            rank === 1 ? "bg-linear-to-br from-blue-600 to-indigo-600 text-white shadow-md shadow-blue-200" : "bg-slate-100 text-slate-600"
          }`}
        >
          {rank}
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[17px] font-semibold leading-snug text-slate-900">{d.diagnosis}</h3>
            {cantMiss ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2 py-0.5 text-[11px] font-semibold text-white">
                <ShieldAlert size={12} aria-hidden="true" />
                Can&apos;t miss
              </span>
            ) : null}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
            <ConfidenceMeter likelihood={d.likelihood} confidence={d.confidence} probability={d.probability} />
            <UrgencyChip urgency={d.urgency} />
            <SeverityBadge severity={d.severity} />
          </div>
          {d.likelihoodBasis ? (
            <p className={`mt-2 text-sm text-slate-500 ${open ? "" : "line-clamp-1"}`}>{d.likelihoodBasis}</p>
          ) : null}
        </div>

        <ChevronDown size={18} className={`mt-2.5 shrink-0 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>

      {open ? (
        <div className="space-y-4 border-t border-slate-100 bg-slate-50/40 py-5 pl-6 pr-5 sm:pl-20">
          <SeverityPanel severity={d.severity} diagnosis={d.diagnosis} />
          {d.reasoning ? (
            <div className="rounded-xl bg-white p-4 ring-1 ring-inset ring-slate-200">
              <h5 className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold text-slate-800">
                <Lightbulb size={16} className="text-amber-500" aria-hidden="true" />
                Clinical reasoning
              </h5>
              <p className="text-sm leading-relaxed text-slate-700">{d.reasoning}</p>
            </div>
          ) : null}

          {d.evidenceFor?.length || d.evidenceAgainst?.length ? (
            <div className="grid gap-4 md:grid-cols-2">
              {d.evidenceFor?.length ? <EvidencePanel icon={CheckCircle2} title="Findings that support it" items={d.evidenceFor} tone="for" /> : null}
              {d.evidenceAgainst?.length ? <EvidencePanel icon={XCircle} title="Findings against it" items={d.evidenceAgainst} tone="against" /> : null}
            </div>
          ) : null}

          {d.recommendedNextTests?.length ? (
            <div className="rounded-xl bg-white p-4 ring-1 ring-inset ring-slate-200">
              <h5 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-slate-800">
                <FlaskConical size={16} className="text-blue-600" aria-hidden="true" />
                Tests to confirm or exclude
              </h5>
              <ol className="grid list-decimal gap-x-8 gap-y-1.5 pl-5 text-sm leading-snug text-slate-700 marker:font-semibold marker:text-blue-500 md:grid-cols-2">
                {d.recommendedNextTests.map((t, i) => (
                  <li key={i}>{t}</li>
                ))}
              </ol>
            </div>
          ) : null}

          {d.redFlags?.length ? (
            <div className="rounded-xl bg-rose-50/60 p-4 ring-1 ring-inset ring-rose-100">
              <h5 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-rose-800">
                <Siren size={16} className="text-rose-600" aria-hidden="true" />
                Red flags for {d.diagnosis.toLowerCase()}
              </h5>
              <ul className="space-y-1.5">
                {d.redFlags.map((flag, i) => (
                  <li key={i} className="flex items-start gap-2 text-sm leading-snug text-rose-900">
                    <span className="mt-1.75 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500" aria-hidden="true" />
                    <span>{flag}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {d.followUp ? (
            <p className="flex items-start gap-2 rounded-xl bg-white p-4 text-sm text-slate-700 ring-1 ring-inset ring-slate-200">
              <CalendarClock size={16} className="mt-0.5 shrink-0 text-blue-600" aria-hidden="true" />
              <span>
                <span className="font-semibold text-slate-800">Follow-up: </span>
                {d.followUp}
                {d.notifiable ? " Notifiable disease: report it to the district health office." : ""}
              </span>
            </p>
          ) : null}

          <div className="space-y-3 pt-1">
            {d.guidelineNote ? <p className="text-xs text-slate-500">{d.guidelineNote}</p> : null}
            {patientId ? <TreatmentPlanPanel patientId={patientId} selection={{ diagnosis: d.diagnosis }} /> : null}
            {diagnosisSearchQuery(d.diagnosis) ? (
              <a
                href={literaturePath(d.diagnosis)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-700 hover:underline"
              >
                <BookOpen size={15} aria-hidden="true" />
                Search the literature for {d.diagnosis}
                <span className="sr-only"> (opens PubMed results in a new tab)</span>
              </a>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
