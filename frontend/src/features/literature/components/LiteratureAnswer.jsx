import { Alert } from "../../../components/ui/Alert";

const ORIGIN_LABEL = { library: "StatPearls", pubmed: "PubMed" };

const VERDICT = {
  supported: { label: "Checked", className: "bg-emerald-50 text-emerald-700" },
  quoted: { label: "Quoted", className: "bg-blue-50 text-blue-700" },
};

function Citations({ numbers }) {
  return numbers.map((n) => (
    <a key={n} href={`#lit-source-${n}`} className="ml-1 text-xs font-semibold text-blue-700 hover:underline">
      [{n}]
    </a>
  ));
}

function SummarySentence({ sentence }) {
  const verdict = VERDICT[sentence.verification?.status];
  return (
    <li className="text-sm leading-relaxed text-slate-800">
      {sentence.text}
      <Citations numbers={sentence.citations || []} />
      {verdict ? (
        <span
          title={sentence.verification?.detail || ""}
          className={`ml-2 rounded-full px-2 py-0.5 text-[10px] font-semibold ${verdict.className}`}
        >
          {verdict.label}
        </span>
      ) : null}
    </li>
  );
}

function SourceItem({ source }) {
  return (
    <li id={`lit-source-${source.n}`} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex gap-2">
        <span className="text-sm font-bold text-slate-500">[{source.n}]</span>
        <div className="min-w-0 flex-1">
          {source.url ? (
            <a
              href={source.url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm font-semibold leading-snug text-blue-700 hover:underline"
            >
              {source.title}
            </a>
          ) : (
            <span className="text-sm font-semibold text-slate-800">{source.title}</span>
          )}
          <p className="mt-1 text-xs text-slate-600">
            {[ORIGIN_LABEL[source.origin] || source.source, source.authors, source.journal, source.year]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <div className="mt-1 flex flex-wrap gap-2 text-[11px] text-slate-500">
            <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold">
              {source.grade === "relevant" ? "Relevant" : "Partly relevant"}
            </span>
            {source.licence ? <span>Licence: {source.licence}</span> : null}
          </div>
          {source.passages?.length ? (
            <details className="mt-2">
              <summary className="cursor-pointer text-xs font-medium text-slate-600">
                Passages used ({source.passages.length})
              </summary>
              <div className="mt-2 space-y-2">
                {source.passages.map((p, i) => (
                  <blockquote key={p.id || i} className="border-l-2 border-slate-200 pl-3 text-xs text-slate-700">
                    {p.section ? <span className="font-semibold">{p.section}: </span> : null}
                    {p.text}
                  </blockquote>
                ))}
              </div>
            </details>
          ) : null}
        </div>
      </div>
    </li>
  );
}

function RetrievalNote({ retrieval }) {
  if (!retrieval) return null;
  const pubmed = retrieval.pubmed;
  return (
    <p className="text-[11px] text-slate-500">
      How the sources were found: {retrieval.reason}
      {pubmed?.used ? ` PubMed was searched (${pubmed.articles} article${pubmed.articles === 1 ? "" : "s"}).` : ""}
      {pubmed?.error ? ` PubMed could not be searched: ${pubmed.error}` : ""}
    </p>
  );
}

/** A cited answer from POST /api/literature/ask: summary, removed sentences, numbered sources and the disclaimer. */
export function LiteratureAnswer({ answer }) {
  const sources = answer.sources || [];
  const removed = answer.removedSentences || [];
  const answered = answer.status === "answered" && answer.summary?.length;

  return (
    <section aria-label="Answer" className="space-y-4">
      {answered ? (
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">
              {answer.mode === "generated" ? "Summary of the sources" : "Quoted from the sources"}
            </h2>
            {answer.aiSummary?.note ? (
              <span className="text-[11px] text-slate-500">{answer.aiSummary.note}</span>
            ) : null}
          </div>
          <ul className="mt-3 list-disc space-y-2 pl-5">
            {answer.summary.map((s, i) => (
              <SummarySentence key={i} sentence={s} />
            ))}
          </ul>
          {answer.notCovered ? (
            <p className="mt-3 text-xs text-slate-600">
              <span className="font-semibold">Not covered by the sources: </span>
              {answer.notCovered}
            </p>
          ) : null}
          {removed.length ? (
            <details className="mt-3">
              <summary className="cursor-pointer text-xs font-medium text-amber-700">
                {removed.length} sentence{removed.length === 1 ? "" : "s"} removed because the sources did not support{" "}
                {removed.length === 1 ? "it" : "them"}
              </summary>
              <ul className="mt-2 space-y-2">
                {removed.map((s, i) => (
                  <li key={i} className="text-xs text-slate-500">
                    <span className="line-through">{s.text}</span>
                    <Citations numbers={s.citations || []} />
                    {s.verification?.detail ? <span className="block not-italic">{s.verification.detail}</span> : null}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      ) : (
        <Alert tone="warning" title="No answer from the literature">
          {answer.message || "The sources found do not answer this question."}
        </Alert>
      )}

      {sources.length ? (
        <div className="space-y-2">
          <h2 className="text-sm font-bold text-slate-900">{answered ? "Sources" : "Related reading"}</h2>
          <ol className="space-y-3">
            {sources.map((s) => (
              <SourceItem key={s.n} source={s} />
            ))}
          </ol>
        </div>
      ) : null}

      <RetrievalNote retrieval={answer.retrieval} />
      {answer.disclaimer ? <p className="text-[11px] font-medium text-slate-600">{answer.disclaimer}</p> : null}
    </section>
  );
}
