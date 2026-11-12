import { useState } from "react";
import { Bot, CheckCircle2, Sparkles } from "lucide-react";
import { useAuth } from "../../../../features/auth/context/AuthContext";
import { aiCheckDrugs } from "../../../../features/medicationSafety/services/medicationSafetyService";

const SEVERITY = {
  critical: { label: "Critical", cls: "bg-rose-600 text-white" },
  warning: { label: "Warning", cls: "bg-amber-100 text-amber-800 ring-1 ring-inset ring-amber-200" },
  info: { label: "Info", cls: "bg-slate-100 text-slate-700" },
};

function DrugResult({ drug }) {
  return (
    <article aria-label={`AI check: ${drug.entered}`} className="rounded-xl border border-violet-100 bg-white p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-sm font-bold text-slate-900">{drug.entered}</h4>
        {drug.identified ? (
          <span className="text-sm text-slate-600">
            {drug.isBrand ? "brand of " : "= "}
            <span className="font-semibold">{drug.ingredients.join(" + ")}</span>
            <span className="ml-1 text-xs text-slate-500">({drug.confidence} confidence)</span>
          </span>
        ) : (
          <span className="text-sm font-medium text-amber-700">The AI could not identify this drug</span>
        )}
      </div>

      {drug.resolvedForRules ? (
        <p className="mt-2 flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-200">
          <CheckCircle2 size={14} aria-hidden="true" />
          Now checked by MedPilot&apos;s rules as {drug.ingredientsRulesKnow.join(", ")}: see the flags below.
        </p>
      ) : (
        <p className="mt-2 rounded-lg bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900 ring-1 ring-inset ring-amber-200">
          MedPilot&apos;s rules still cannot check it. Use the AI findings below and confirm it in another reference.
        </p>
      )}

      {drug.findings.length ? (
        <ul className="mt-3 space-y-1.5">
          {drug.findings.map((f, i) => {
            const s = SEVERITY[f.severity] ?? SEVERITY.info;
            return (
              <li key={i} className="flex items-start gap-2 text-sm text-slate-700">
                <span className={`mt-0.5 shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${s.cls}`}>{s.label}</span>
                <span>{f.message}</span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-slate-500">The AI found nothing specific to this patient.</p>
      )}
      {drug.usualAdultDose ? <p className="mt-2 text-xs text-slate-500">Usual adult dose: {drug.usualAdultDose}</p> : null}
      {drug.summary ? <p className="mt-1 text-xs text-slate-500">{drug.summary}</p> : null}
    </article>
  );
}

/**
 * AI help for drugs the safety rules do not recognise. Only on the doctor's click (billed). The rule-based flags stay
 * as they are: the AI can let the rules check a brand under its generic name, and adds its own labelled findings.
 */
export function AiDrugCheck({ payload, result, onResult }) {
  const { token } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      onResult(await aiCheckDrugs(token, payload));
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="AI drug check" className="space-y-3 rounded-2xl border border-violet-200 bg-violet-50/50 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Bot size={18} className="text-violet-700" aria-hidden="true" />
        <h3 className="text-sm font-bold text-violet-900">AI check for drugs the rules do not know</h3>
        {result?.model ? <span className="ml-auto text-[11px] text-violet-700">{result.model}</span> : null}
      </div>

      {!result ? (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={run}
            disabled={busy || !payload}
            className="inline-flex items-center gap-2 rounded-xl bg-linear-to-r from-violet-600 to-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:from-violet-700 hover:to-indigo-700 disabled:cursor-wait disabled:opacity-70"
          >
            <Sparkles size={16} aria-hidden="true" />
            {busy ? "The AI is checking…" : "Check unknown drugs with AI"}
          </button>
          <p className="text-xs text-slate-600">
            The AI identifies brand names (so the rules can check them) and checks the rest for this patient. About $0.01.
          </p>
        </div>
      ) : result.drugs.length === 0 ? (
        <p className="text-sm text-slate-600">Every drug is known to MedPilot&apos;s rules: nothing for the AI to check.</p>
      ) : (
        <div className="space-y-2.5">
          {result.drugs.map((d) => (
            <DrugResult key={d.entered} drug={d} />
          ))}
        </div>
      )}

      {error ? <p className="text-sm font-medium text-rose-700">{error.message}</p> : null}
      <p className="text-[11px] text-violet-800/80">
        AI findings are a second opinion, not rule-based checks. They never remove a flag, and you still confirm any drug the rules could not check.
      </p>
    </section>
  );
}
