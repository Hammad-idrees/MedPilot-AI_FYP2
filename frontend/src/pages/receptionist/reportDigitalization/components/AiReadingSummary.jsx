import { Bot } from "lucide-react";

const MODE = { text: "AI text clean-up", vision: "AI second reader" };

/** How the AI reading compared with the OCR, above the results table. */
export function AiReadingSummary({ ai, rows }) {
  const count = (check) => rows.filter((r) => r.aiCheck === check).length;
  const differ = count("disagree");
  const aiOnly = count("ai_only");
  const used = Boolean(ai.model);
  return (
    <section
      aria-label="AI reading"
      className={`rounded-2xl border px-4 py-3 ${used ? (differ || aiOnly ? "border-amber-200 bg-amber-50/60" : "border-emerald-200 bg-emerald-50/60") : "border-slate-200 bg-slate-50"}`}
    >
      <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">
        <Bot size={16} className="text-violet-600" aria-hidden="true" />
        {MODE[ai.mode] ?? "AI reader"}
        {ai.model ? <span className="text-xs font-normal text-slate-500">({ai.model})</span> : null}
      </p>
      {ai.summary ? <p className="mt-1 text-sm text-slate-700">{ai.summary}</p> : null}
      {used && (differ || aiOnly) ? (
        <p className="mt-1 text-xs font-medium text-amber-800">
          Check the highlighted rows against the original report. Where the readings differ, keep the OCR value or use the AI&apos;s.
        </p>
      ) : null}
    </section>
  );
}
