import { BookOpen, BookOpenCheck, CheckCircle2, CircleAlert, ExternalLink, FlaskConical, Gavel, Loader2, MessageSquareWarning, Search, ShieldCheck, Stethoscope, XCircle } from "lucide-react";
import { DontMissList } from "./NarrowingSection";

// Diagnosis 2.0 evidence review: MedGemma reads StatPearls for the diseases in question, a second pass challenges the
// review, and every sentence is checked against the source it cites. Only supported sentences are shown here.

const label = (id) => String(id || "").replace(/_/g, " ");
const title = (id) => label(id).replace(/^\w/, (c) => c.toUpperCase());

/** "medgemma_modal:google/medgemma-27b-text-it:full" -> "MedGemma 27B". */
function modelName(model) {
  const parts = String(model || "").split(":");
  // the model id ("google/medgemma-27b-text-it") is the part with a slash; the first part is only the backend name
  const raw = parts.find((p) => p.includes("/")) || parts[1] || parts[0];
  const size = raw.match(/(\d+)b/i);
  return /medgemma/i.test(raw) ? `MedGemma ${size ? size[1] + "B" : ""}`.trim() : raw;
}

/** The same sentence or test written twice (by the reviewer and the sceptic) is shown once. */
function unique(items, key) {
  const seen = new Set();
  return items.filter((x) => {
    const k = key(x).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function Cite({ numbers, sources }) {
  if (!numbers?.length) return null;
  return (
    <span className="ml-1 inline-flex gap-0.5 align-middle">
      {numbers.map((n) => {
        const s = sources.find((x) => x.n === n);
        const cls = "inline-flex h-4 min-w-4 items-center justify-center rounded bg-violet-100 px-1 text-[10px] font-bold text-violet-700";
        return s?.url ? (
          <a key={n} href={s.url} target="_blank" rel="noreferrer noopener" className={`${cls} hover:bg-violet-200`} title={s.title}>
            {n}
          </a>
        ) : (
          <span key={n} className={cls} title={s?.title}>
            {n}
          </span>
        );
      })}
    </span>
  );
}

function Claim({ c, sources }) {
  return (
    <li className="flex gap-2 text-sm leading-relaxed text-slate-800">
      <CheckCircle2 size={14} className="mt-1 shrink-0 text-emerald-500" aria-label="Supported by its source" />
      <span>
        {c.text}
        <Cite numbers={c.citations} sources={sources} />
      </span>
    </li>
  );
}

function Pipeline({ mode }) {
  const steps = [
    { icon: Search, text: "StatPearls" },
    { icon: Stethoscope, text: "Reviewer" },
    { icon: MessageSquareWarning, text: "Sceptic" },
    ...(mode === "full" ? [{ icon: Gavel, text: "Judge" }] : []),
    { icon: ShieldCheck, text: "Fact-check" },
  ];
  return (
    <ol className="flex flex-wrap items-center gap-1 text-[11px] font-medium text-slate-500" aria-label="How the review was made">
      {steps.map((st, i) => (
        <li key={st.text} className="flex items-center gap-1">
          <span className="inline-flex items-center gap-1 rounded-md bg-white px-1.5 py-0.5 ring-1 ring-inset ring-slate-200">
            <st.icon size={11} aria-hidden="true" />
            {st.text}
          </span>
          {i < steps.length - 1 ? <span aria-hidden="true">→</span> : null}
        </li>
      ))}
    </ol>
  );
}

function VerificationHeader({ review, seconds }) {
  const counts = review.counts;
  const checked = counts ? counts.supported + counts.unsupported + counts.contradicted + counts.uncited : 0;
  const share = checked ? counts.supported / checked : 0;
  const removed = checked - (counts?.supported || 0);
  const ok = review.verified;
  return (
    <div className={`rounded-2xl border p-4 ${ok ? "border-emerald-200 bg-emerald-50/60" : "border-amber-200 bg-amber-50/60"}`}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${ok ? "bg-emerald-600 text-white" : "bg-amber-500 text-white"}`}>
            {ok ? <ShieldCheck size={20} aria-hidden="true" /> : <CircleAlert size={20} aria-hidden="true" />}
          </span>
          <div>
            <p className={`text-sm font-bold ${ok ? "text-emerald-900" : "text-amber-900"}`}>
              {review.evidence ? (ok ? "Checked against StatPearls" : "Partly checked") : "Review without sources"}
            </p>
            {checked ? (
              <p className="text-xs text-slate-600">
                {counts.supported} of {checked} sentences supported by their source
                {removed ? `; ${removed} removed because their source did not support them.` : ": none had to be removed."}
              </p>
            ) : null}
            <div className="mt-2">
              <Pipeline mode={review.mode} />
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {review.model ? (
            <span className="rounded-lg bg-white px-2.5 py-1 font-semibold text-violet-700 ring-1 ring-inset ring-violet-200" title={review.model}>
              {modelName(review.model)}
            </span>
          ) : null}
          {typeof seconds === "number" ? <span className="rounded-lg bg-white px-2.5 py-1 font-medium text-slate-600 ring-1 ring-inset ring-slate-200">{Math.round(seconds)} s</span> : null}
        </div>
      </div>
      {checked ? (
        <div className="mt-3">
          <div className="flex h-2 overflow-hidden rounded-full bg-slate-200" role="img" aria-label={`${counts.supported} kept, ${removed} removed`}>
            <span className="bg-emerald-500" style={{ width: `${share * 100}%` }} />
            <span className="bg-rose-300" style={{ width: `${(1 - share) * 100}%` }} />
          </div>
          <div className="mt-1 flex justify-between text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1">
              <CheckCircle2 size={11} className="text-emerald-600" aria-hidden="true" /> {counts.supported} kept (supported)
            </span>
            <span className="inline-flex items-center gap-1">
              <XCircle size={11} className="text-rose-500" aria-hidden="true" /> {removed} removed
              {counts.contradicted ? ` (${counts.contradicted} contradicted by the source)` : ""}
            </span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Result({ data }) {
  const review = data.review;
  if (!data.reviewed || !review) {
    return <p className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">{data.reason || "No review was needed for this case."}</p>;
  }
  const sources = review.citations || [];
  const byDisease = {};
  for (const c of review.claims.filter((c) => c.part === "disease")) (byDisease[c.disease] ||= []).push(c);
  const objections = unique(review.claims.filter((c) => c.part === "objection"), (c) => c.text);
  const tests = unique(review.claims.filter((c) => c.part === "test"), (c) => c.text.split(":")[0]);
  const fitById = Object.fromEntries((review.fit || []).map((f) => [f.id, f]));
  const diseaseIds = [...new Set([...(review.fit || []).map((f) => f.id), ...Object.keys(byDisease)])].filter((id) => {
    const fit = fitById[id];
    return (byDisease[id] || []).length || fit?.supports?.length || fit?.against?.length;
  });

  return (
    <div className="space-y-4">
      <VerificationHeader review={review} seconds={data.seconds} />
      {review.fallbackReason ? <p className="text-sm text-amber-800">Evidence could not be used ({review.fallbackReason}); the review below has no sources.</p> : null}
      {review.error ? <p className="text-sm text-red-700">The language model failed: {review.error}</p> : null}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        {/* Left: the review, disease by disease */}
        <div className="space-y-3">
          {diseaseIds.length ? (
            <>
              <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <Stethoscope size={13} aria-hidden="true" /> Review by disease
              </p>
              {diseaseIds.map((id) => {
                const fit = fitById[id];
                const claims = unique(byDisease[id] || [], (c) => c.text);
                return (
                  <article key={id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                    <h5 className="text-sm font-bold text-slate-900">{title(id)}</h5>
                    {fit?.supports?.length || fit?.against?.length ? (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {(fit?.supports || []).map((s) => (
                          <span key={`s-${s}`} className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-800 ring-1 ring-inset ring-emerald-200">
                            ✓ {label(s)}
                          </span>
                        ))}
                        {(fit?.against || []).map((s) => (
                          <span key={`a-${s}`} className="rounded-md bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-inset ring-amber-200">
                            ✗ {label(s)}
                          </span>
                        ))}
                      </div>
                    ) : null}
                    {claims.length ? <ul className="mt-2.5 space-y-1.5">{claims.map((c, i) => <Claim key={i} c={c} sources={sources} />)}</ul> : null}
                  </article>
                );
              })}
            </>
          ) : null}

          {objections.length ? (
            <div className="rounded-xl border border-violet-200 bg-violet-50/60 p-4">
              <p className="flex items-center gap-1.5 text-sm font-bold text-violet-900">
                <MessageSquareWarning size={15} aria-hidden="true" /> Second opinion (sceptic)
              </p>
              <p className="mt-0.5 text-[11px] text-violet-800/80">A second pass that challenges the review: what does not fit, what else it could be.</p>
              <ul className="mt-2 space-y-1.5">{objections.map((c, i) => <Claim key={i} c={c} sources={sources} />)}</ul>
            </div>
          ) : null}
        </div>

        {/* Right: tests and sources */}
        <div className="space-y-3">
          {tests.length ? (
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                <FlaskConical size={15} className="text-blue-600" aria-hidden="true" /> Tests the evidence supports
              </p>
              <ol className="mt-2 space-y-2">
                {tests.map((c, i) => {
                  const [name, ...rest] = c.text.split(":");
                  return (
                    <li key={i} className="flex gap-2.5 text-sm">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-50 text-[11px] font-bold text-blue-700">{i + 1}</span>
                      <span className="text-slate-700">
                        {rest.length ? (
                          <>
                            <span className="font-semibold text-slate-900">{name}</span>: {rest.join(":").trim()}
                          </>
                        ) : (
                          c.text
                        )}
                        <Cite numbers={c.citations} sources={sources} />
                      </span>
                    </li>
                  );
                })}
              </ol>
            </div>
          ) : null}

          {sources.length ? (
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                <BookOpen size={15} className="text-violet-600" aria-hidden="true" /> Sources
              </p>
              <ol className="mt-2 space-y-1.5">
                {sources.map((s) => (
                  <li key={s.n} className="flex items-start gap-2 text-sm">
                    <span className="flex h-5 min-w-5 items-center justify-center rounded bg-violet-100 px-1 text-[11px] font-bold text-violet-700">{s.n}</span>
                    <span className="min-w-0">
                      {s.url ? (
                        <a href={s.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline">
                          {s.title} <ExternalLink size={11} aria-hidden="true" />
                        </a>
                      ) : (
                        <span className="font-medium text-slate-800">{s.title}</span>
                      )}
                      <span className="block text-[11px] text-slate-400">StatPearls</span>
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          ) : null}
        </div>
      </div>

      <DontMissList items={review.dontMiss} note="Our model's serious alternatives, and any the review added with a supported reason." />

      {data.disclaimer ? <p className="rounded-xl bg-slate-50 px-4 py-2.5 text-xs text-slate-500">{data.disclaimer}</p> : null}
    </div>
  );
}

function LoadingSteps() {
  const steps = ["Finding the StatPearls chapters for these diseases", "MedGemma writes a cited review", "A sceptic pass challenges it", "Every sentence is checked against its source"];
  return (
    <div className="rounded-xl border border-violet-100 bg-white p-4" aria-busy="true">
      <ul className="space-y-2">
        {steps.map((st) => (
          <li key={st} className="flex items-center gap-2 text-sm text-slate-600">
            <Loader2 size={14} className="animate-spin text-violet-500" aria-hidden="true" />
            {st}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-slate-500">
        About 30–60 seconds when the model is running; the first review after a pause can take several minutes while the cloud GPU starts.
      </p>
    </div>
  );
}

/** Nothing is sent until the doctor presses the button; the review never changes the model's probabilities. */
export function EvidenceReviewPanel({ review, isLoading, error, onRun }) {
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 rounded-2xl border border-violet-200 bg-violet-50/50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="max-w-3xl text-sm text-slate-700">
          Optional. MedGemma reads StatPearls for the diseases in question and writes a cited review; a second pass challenges it, and every
          sentence is checked against its source. Only de-identified findings are sent. It never changes the model&apos;s percentages.
        </p>
        <button
          type="button"
          onClick={onRun}
          disabled={isLoading}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-violet-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600"
        >
          <BookOpenCheck size={16} aria-hidden="true" />
          {isLoading ? "Reviewing the evidence…" : review ? "Review again" : "Run evidence review"}
        </button>
      </div>
      {isLoading ? <LoadingSteps /> : null}
      {error ? (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">
          The evidence review failed: {error.message || "request failed"}. The model&apos;s report above is unaffected.
        </p>
      ) : null}
      {review && !isLoading ? <Result data={review} /> : null}
    </div>
  );
}
