import { useState } from "react";
import { BookOpen, Sparkles } from "lucide-react";
import { Alert } from "../../../components/ui/Alert";
import { useAuth } from "../../auth/context/AuthContext";
import { useRequest } from "../../decisionSupport/hooks/useRequest";
import { draftWithAi, getVersion, listLibrary, reviseGuideline } from "../services/guidelineLibraryService";
import { GuidelineVersionDetail } from "./GuidelineVersionDetail";
import { StatusChip } from "./StatusChip";

const field =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100";

function DraftForm({ onCreated }) {
  const { token } = useAuth();
  const [condition, setCondition] = useState("");
  const [sourceNotes, setSourceNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  return (
    <form
      className="space-y-3 rounded-2xl border border-violet-200 bg-linear-to-br from-violet-50 to-white p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          onCreated((await draftWithAi(token, { condition, sourceNotes: sourceNotes || null })).version);
          setCondition("");
          setSourceNotes("");
        } catch (err) {
          setError(err);
        } finally {
          setBusy(false);
        }
      }}
    >
      <h3 className="flex items-center gap-2 text-sm font-semibold text-violet-900">
        <Sparkles size={16} aria-hidden="true" /> Draft a new guideline with AI
      </h3>
      <input className={field} placeholder="Condition, e.g. Uncomplicated malaria" value={condition} onChange={(e) => setCondition(e.target.value)} />
      <textarea
        className={field}
        rows={3}
        placeholder="Source notes (optional): the guideline to follow, e.g. WHO Guidelines for malaria 2023, or key recommendations"
        value={sourceNotes}
        onChange={(e) => setSourceNotes(e.target.value)}
      />
      {error ? (
        <Alert tone="error" title="The AI could not draft it">
          {error.message}
        </Alert>
      ) : null}
      <button
        type="submit"
        disabled={busy || condition.trim().length < 3}
        className="w-full rounded-xl bg-linear-to-r from-violet-600 to-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
      >
        {busy ? "Drafting… (about a minute)" : "Draft with AI"}
      </button>
      <p className="text-[11px] text-slate-500">The draft is not used for patients until a doctor reviews and approves it. About $0.05–0.10 per draft.</p>
    </form>
  );
}

const GROUPS = [
  ["DRAFT", "Awaiting review"],
  ["PUBLISHED", "Published"],
  ["REJECTED", "Rejected"],
  ["RETIRED", "Retired"],
];

/** The guideline library: AI drafts, a doctor's review, and the published versions in use. */
export function GuidelineLibrary() {
  const { token } = useAuth();
  const [refresh, setRefresh] = useState(0);
  const library = useRequest(`library|${refresh}`, listLibrary);
  const [selectedId, setSelectedId] = useState(null);
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState(null);

  const open = async (id) => {
    setSelectedId(id);
    setSelected(null);
    setError(null);
    try {
      setSelected((await getVersion(token, id)).version);
    } catch (e) {
      setError(e);
    }
  };
  const changed = (version) => {
    setSelected(version);
    setSelectedId(version.id);
    setRefresh((n) => n + 1);
  };
  const revise = async (slug) => {
    setError(null);
    try {
      changed((await reviseGuideline(token, slug)).version);
    } catch (e) {
      if (e.data?.versionId) open(e.data.versionId);
      else setError(e);
    }
  };

  const versions = library.data?.versions ?? [];
  const builtIn = library.data?.builtIn ?? [];

  return (
    <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
      <aside className="space-y-5">
        <DraftForm onCreated={changed} />

        {library.error ? (
          <Alert tone="error" title="Could not load the library">
            {library.error.message}
          </Alert>
        ) : null}

        {GROUPS.map(([status, title]) => {
          const items = versions.filter((v) => v.status === status);
          if (!items.length) return null;
          return (
            <section key={status}>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                {title} ({items.length})
              </h3>
              <ul className="space-y-1.5">
                {items.map((v) => (
                  <li key={v.id}>
                    <button
                      type="button"
                      onClick={() => open(v.id)}
                      className={`w-full rounded-xl border px-3 py-2.5 text-left transition ${selectedId === v.id ? "border-blue-300 bg-blue-50" : "border-slate-200 bg-white hover:border-slate-300"}`}
                    >
                      <span className="block truncate text-sm font-medium text-slate-900">{v.name}</span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        v{v.version} · {v.origin === "AI" ? "AI draft" : "revision"}
                        {status === "DRAFT" ? (
                          <span className={v.validation.ok ? "text-emerald-700" : "text-rose-700"}>
                            {v.validation.ok ? "· checks pass" : `· ${v.validation.errors} problem${v.validation.errors === 1 ? "" : "s"}`}
                          </span>
                        ) : null}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}

        <details className="rounded-xl border border-slate-200 bg-white">
          <summary className="cursor-pointer px-3 py-2.5 text-sm font-semibold text-slate-700">Built-in guidelines ({builtIn.length}): review or correct</summary>
          <ul className="divide-y divide-slate-100 border-t border-slate-100">
            {builtIn.map((g) => (
              <li key={g.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                <span className="min-w-0 truncate text-slate-700">{g.name}</span>
                <button type="button" onClick={() => revise(g.id)} className="shrink-0 text-xs font-semibold text-blue-700 hover:underline">
                  Revise
                </button>
              </li>
            ))}
          </ul>
        </details>
      </aside>

      <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        {error ? (
          <Alert tone="error" title="Something went wrong">
            {error.message}
          </Alert>
        ) : null}
        {selected ? (
          <GuidelineVersionDetail key={`${selected.id}|${selected.updatedAt}`} version={selected} onChanged={changed} />
        ) : selectedId ? (
          <p className="text-sm text-slate-500">Loading…</p>
        ) : (
          <div className="flex flex-col items-center justify-center gap-2 py-16 text-center text-slate-500">
            <BookOpen size={32} aria-hidden="true" />
            <p className="text-sm font-medium">Choose a guideline, or draft a new one with AI.</p>
            <p className="max-w-md text-xs">
              The AI drafts, MedPilot checks it automatically, and a doctor reviews and approves it. Only approved guidelines are used for patients.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
