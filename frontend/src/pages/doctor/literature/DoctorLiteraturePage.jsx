import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Alert } from "../../../components/ui/Alert";
import { useAuth } from "../../../features/auth/context/AuthContext";
import { useRequest } from "../../../features/decisionSupport/hooks/useRequest";
import { ArticleList } from "../../../features/literature/components/ArticleList";
import { searchLiterature } from "../../../features/literature/services/literatureService";
import {
  FILTER_OPTIONS,
  MAX_QUERY_LENGTH,
  isSearchable,
} from "../../../features/literature/utils/queries";
import { DoctorTopNavbar } from "../dashboard/components/DoctorTopNavbar";

const fieldClass =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100";

export function DoctorLiteraturePage() {
  const { user, logout } = useAuth();
  // The submitted search lives in the URL so it can be shared, bookmarked and opened from a diagnosis.
  const [params, setParams] = useSearchParams();
  const submitted = params.get("q") || "";
  const filter = FILTER_OPTIONS.some((o) => o.value === params.get("filter")) ? params.get("filter") : "none";

  const [draft, setDraft] = useState(submitted);

  const key = isSearchable(submitted) ? `lit|${submitted}|${filter}` : null;
  const results = useRequest(key, (token) => searchLiterature(token, { q: submitted, filter }));

  const onSubmit = (event) => {
    event.preventDefault();
    if (!isSearchable(draft)) return;
    setParams({ q: draft.trim(), ...(filter !== "none" ? { filter } : {}) });
  };

  const onFilter = (event) => {
    const next = event.target.value;
    if (!submitted) return;
    setParams({ q: submitted, ...(next !== "none" ? { filter: next } : {}) });
  };

  const articles = results.data?.results ?? [];

  return (
    <div className="min-h-screen bg-slate-50">
      <DoctorTopNavbar user={user} onLogout={logout} />
      <main className="mx-auto w-full max-w-4xl space-y-5 px-4 py-7 md:px-8">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Medical literature</h1>
          <p className="mt-1 text-sm text-slate-500">
            Search PubMed. Only the words you type are sent; no patient information leaves MedPilot.
          </p>
        </div>

        <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-[1fr_auto_auto]" role="search">
          <label className="space-y-1">
            <span className="text-[12px] font-medium text-slate-600">Search terms</span>
            <input
              className={fieldClass}
              value={draft}
              maxLength={MAX_QUERY_LENGTH}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="e.g. community-acquired pneumonia antibiotic duration"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[12px] font-medium text-slate-600">Show</span>
            <select className={fieldClass} value={filter} onChange={onFilter}>
              {FILTER_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <button
            type="submit"
            disabled={!isSearchable(draft)}
            className="self-end rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Search
          </button>
        </form>

        {results.error ? (
          <Alert tone="error" title="Search failed">
            {results.error.message || "Request failed"}
          </Alert>
        ) : null}

        {results.isLoading ? <p className="text-sm text-slate-500">Searching PubMed…</p> : null}

        {results.data ? (
          <section aria-label="Search results" className="space-y-3">
            <p className="text-xs text-slate-500">
              {results.data.total === 0
                ? "No articles found. Try fewer or broader terms."
                : `Showing ${articles.length} of ${results.data.total.toLocaleString()} articles, most relevant first.`}
              {results.data.cached ? " (saved result)" : ""}
            </p>
            <ArticleList articles={articles} />
            <p className="text-[11px] text-slate-500">
              Source: PubMed, National Library of Medicine. Titles link to the article on pubmed.ncbi.nlm.nih.gov.
              Results are a starting point for reading, not clinical advice.
            </p>
          </section>
        ) : null}

        {!submitted ? (
          <p className="text-sm text-slate-500">Enter at least 3 characters to search.</p>
        ) : null}
      </main>
    </div>
  );
}
