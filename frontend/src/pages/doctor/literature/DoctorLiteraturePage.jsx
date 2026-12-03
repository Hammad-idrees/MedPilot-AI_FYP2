import { useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Alert } from "../../../components/ui/Alert";
import { useAuth } from "../../../features/auth/context/AuthContext";
import { useRequest } from "../../../features/decisionSupport/hooks/useRequest";
import { ArticleList } from "../../../features/literature/components/ArticleList";
import { LiteratureAnswer } from "../../../features/literature/components/LiteratureAnswer";
import { askLiterature, searchLiterature } from "../../../features/literature/services/literatureService";
import {
  FILTER_OPTIONS,
  MAX_QUERY_LENGTH,
  MAX_QUESTION_LENGTH,
  isAskable,
  isSearchable,
} from "../../../features/literature/utils/queries";
import { DoctorTopNavbar } from "../dashboard/components/DoctorTopNavbar";

const fieldClass =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100";

const TABS = [
  { value: "search", label: "Search PubMed" },
  { value: "ask", label: "Ask a question" },
];

// The question is posted only when the doctor presses Ask (it can call Claude), never from the URL.
function AskPanel() {
  const { token } = useAuth();
  const [question, setQuestion] = useState("");
  const [allowPubmed, setAllowPubmed] = useState(true);
  const [state, setState] = useState({
    loading: false,
    answer: null,
    error: null,
  });
  const latest = useRef(0);

  const onAsk = async (event) => {
    event.preventDefault();
    if (!isAskable(question) || state.loading) return;
    const id = ++latest.current;
    setState({ loading: true, answer: null, error: null });
    try {
      const answer = await askLiterature(token, {
        question: question.trim(),
        allowPubmed,
      });
      if (id === latest.current) setState({ loading: false, answer, error: null });
    } catch (error) {
      if (id === latest.current) setState({ loading: false, answer: null, error });
    }
  };

  return (
    <div className="space-y-4">
      <Alert tone="info" title="Do not include patient details">
        Ask a general clinical question (e.g. a drug, dose or condition). Names, ages, dates and record numbers are not
        needed; the question is sent to the literature service and to the AI that writes the summary.
      </Alert>
      <form onSubmit={onAsk} className="space-y-3" aria-label="Ask a question">
        <label className="block space-y-1">
          <span className="text-[12px] font-medium text-slate-600">Question</span>
          <textarea
            className={`${fieldClass} min-h-[84px]`}
            value={question}
            maxLength={MAX_QUESTION_LENGTH}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="e.g. What is the first-line antibiotic for acute otitis media in children with penicillin allergy?"
          />
        </label>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-xs text-slate-600">
            <input type="checkbox" checked={allowPubmed} onChange={(e) => setAllowPubmed(e.target.checked)} />
            Also search PubMed when the library is not enough or recent evidence is asked for
          </label>
          <button
            type="submit"
            disabled={!isAskable(question) || state.loading}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {state.loading ? "Answering…" : "Ask"}
          </button>
        </div>
      </form>

      {state.loading ? (
        <p className="text-sm text-slate-500" role="status">
          Searching the library, grading the passages and checking every sentence… this can take up to a minute.
        </p>
      ) : null}
      {state.error ? (
        <Alert tone="error" title="Could not answer">
          {state.error.message || "Request failed"}
        </Alert>
      ) : null}
      {state.answer ? <LiteratureAnswer answer={state.answer} /> : null}
      {!state.answer && !state.loading && !state.error ? (
        <p className="text-sm text-slate-500">
          Answers come from StatPearls (and PubMed when needed), with numbered sources. Every AI sentence is checked
          against the source it cites; unsupported sentences are removed.
        </p>
      ) : null}
    </div>
  );
}

export function DoctorLiteraturePage() {
  const { user, logout } = useAuth();
  // The submitted search lives in the URL so it can be shared, bookmarked and opened from a diagnosis.
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "ask" ? "ask" : "search";
  const submitted = params.get("q") || "";
  const filter = FILTER_OPTIONS.some((o) => o.value === params.get("filter")) ? params.get("filter") : "none";

  const [draft, setDraft] = useState(submitted);

  const key = tab === "search" && isSearchable(submitted) ? `lit|${submitted}|${filter}` : null;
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

  const onTab = (next) => {
    const rest = Object.fromEntries(params);
    delete rest.tab;
    setParams(next === "ask" ? { ...rest, tab: "ask" } : rest);
  };

  const articles = results.data?.results ?? [];

  return (
    <div className="min-h-screen bg-slate-50">
      <DoctorTopNavbar user={user} onLogout={logout} />
      <main className="mx-auto w-full max-w-4xl space-y-5 px-4 py-7 md:px-8">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Medical literature</h1>
          <p className="mt-1 text-sm text-slate-500">
            Search PubMed, or ask a question and get a short answer with numbered sources.
          </p>
        </div>

        <div role="tablist" aria-label="Literature tools" className="flex gap-1 border-b border-slate-200">
          {TABS.map((t) => (
            <button
              key={t.value}
              type="button"
              role="tab"
              aria-selected={tab === t.value}
              onClick={() => onTab(t.value)}
              className={`-mb-px border-b-2 px-3 py-2 text-sm font-semibold transition ${
                tab === t.value
                  ? "border-blue-600 text-blue-700"
                  : "border-transparent text-slate-500 hover:text-slate-700"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === "ask" ? <AskPanel /> : null}

        {tab === "search" ? (
          <>
            <p className="text-xs text-slate-500">
              Only the words you type are sent; no patient information leaves MedPilot.
            </p>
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

            {!submitted ? <p className="text-sm text-slate-500">Enter at least 3 characters to search.</p> : null}
          </>
        ) : null}
      </main>
    </div>
  );
}
