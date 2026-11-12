export function ArticleList({ articles }) {
  return (
    <ul className="space-y-3">
      {articles.map((a) => (
        <li key={a.pmid} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <a
            href={a.url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm font-semibold leading-snug text-blue-700 hover:underline"
          >
            {a.title || `PubMed article ${a.pmid}`}
          </a>
          <p className="mt-1 text-xs text-slate-600">
            {[a.authors, a.journal, a.published].filter(Boolean).join(" · ")}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
            {a.types.map((t) => (
              <span key={t} className="rounded-full bg-blue-50 px-2 py-0.5 font-semibold text-blue-700">
                {t}
              </span>
            ))}
            <span className="text-slate-500">PMID {a.pmid}</span>
            {a.doi ? (
              <a
                href={`https://doi.org/${encodeURI(a.doi)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-slate-500 hover:underline"
              >
                DOI {a.doi}
              </a>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}
