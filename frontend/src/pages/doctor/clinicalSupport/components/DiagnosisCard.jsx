import { useState } from "react";
import { BookOpen, CheckCircle2, ChevronDown, FlaskConical, Lightbulb, ShieldAlert, XCircle } from "lucide-react";
import { TreatmentPlanPanel } from "../../../../features/decisionSupport/components/TreatmentPlanPanel";
import { literaturePath, diagnosisSearchQuery } from "../../../../features/literature/utils/queries";
import { ConfidenceMeter, UrgencyChip } from "./ClinicalBadges";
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
            <ConfidenceMeter likelihood={d.likelihood} confidence={d.confidence} />
            <UrgencyChip urgency={d.urgency} />
          </div>
          {d.likelihoodBasis ? (
            <p className={`mt-2 text-sm text-slate-500 ${open ? "" : "line-clamp-1"}`}>{d.likelihoodBasis}</p>
          ) : null}
        </div>

        <ChevronDown size={18} className={`mt-2.5 shrink-0 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>

      {open ? (
        <div className="space-y-4 border-t border-slate-100 bg-slate-50/40 py-5 pl-6 pr-5 sm:pl-20">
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

          <div className="space-y-3 pt-1">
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
