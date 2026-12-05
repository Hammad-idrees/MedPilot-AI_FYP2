import { BookOpenCheck, CircleAlert, ExternalLink, ShieldCheck } from "lucide-react";
import { DontMissList } from "./NarrowingSection";

// Diagnosis 2.0 evidence review: MedGemma reads StatPearls for the diseases in question, a second pass challenges the
// review, and every sentence is checked against the source it cites. Only supported sentences are shown here.

function Cite({ numbers, sources }) {
  if (!numbers?.length) return null;
  return (
    <span className="ml-1 text-xs font-semibold text-violet-700">
      {numbers.map((n) => {
        const s = sources.find((x) => x.n === n);
        return s?.url ? (
          <a key={n} href={s.url} target="_blank" rel="noreferrer noopener" className="hover:underline" title={s.title}>
            [{n}]
          </a>
        ) : (
          <span key={n} title={s?.title}>[{n}]</span>
        );
      })}
    </span>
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
  const objections = review.claims.filter((c) => c.part === "objection");
  const tests = review.claims.filter((c) => c.part === "test");
  const counts = review.counts;
  const checked = counts ? counts.supported + counts.unsupported + counts.contradicted + counts.uncited : 0;
  const fitById = Object.fromEntries((review.fit || []).map((f) => [f.id, f]));
  const label = (id) => id.replace(/_/g, " ");

  return (
    <div className="space-y-4">
      <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border px-4 py-2.5 text-sm ${review.verified ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
        {review.verified ? <ShieldCheck size={16} aria-hidden="true" /> : <CircleAlert size={16} aria-hidden="true" />}
        <span className="font-semibold">{review.evidence ? (review.verified ? "Checked against StatPearls" : "Partly checked") : "Review without sources"}</span>
        {checked ? <span>{counts.supported} of {checked} sentences supported by their source; the rest were removed.</span> : null}
        {review.model ? <span className="text-xs opacity-80">{review.model.split(":")[1] || review.model}{review.mode === "full" ? " · reviewer, sceptic and judge" : review.mode === "fast" ? " · reviewer and sceptic" : ""}</span> : null}
        {typeof data.seconds === "number" ? <span className="text-xs opacity-80">{Math.round(data.seconds)} s</span> : null}
      </div>
      {review.fallbackReason ? <p className="text-sm text-amber-800">Evidence could not be used ({review.fallbackReason}); the review below has no sources.</p> : null}
      {review.error ? <p className="text-sm text-red-700">The language model failed: {review.error}</p> : null}

      {Object.keys(byDisease).length || review.fit?.length ? (
        <ul className="space-y-2">
          {[...new Set([...(review.fit || []).map((f) => f.id), ...Object.keys(byDisease)])].map((id) => {
            const fit = fitById[id];
            const claims = byDisease[id] || [];
            if (!claims.length && !fit?.supports?.length && !fit?.against?.length) return null;
            return (
              <li key={id} className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
                <p className="font-semibold capitalize text-slate-900">{label(id)}</p>
                {fit?.supports?.length ? <p className="mt-0.5 text-slate-600">Fits: {fit.supports.map(label).join(", ")}</p> : null}
                {fit?.against?.length ? <p className="mt-0.5 text-slate-600">Against: {fit.against.map(label).join(", ")}</p> : null}
                {claims.map((c, i) => (
                  <p key={i} className="mt-1 text-slate-800">
                    {c.text}
                    <Cite numbers={c.citations} sources={sources} />
                  </p>
                ))}
              </li>
            );
          })}
        </ul>
      ) : null}

      {objections.length ? (
        <div className="rounded-xl border border-violet-200 bg-violet-50/60 px-4 py-3 text-sm">
          <p className="font-semibold text-violet-900">Second opinion (sceptic)</p>
          {objections.map((c, i) => (
            <p key={i} className="mt-1 text-slate-800">
              {c.text}
              <Cite numbers={c.citations} sources={sources} />
            </p>
          ))}
        </div>
      ) : null}

      <DontMissList items={review.dontMiss} note="Our model's serious alternatives, and any the review added with a supported reason." />

      {tests.length ? (
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
          <p className="font-semibold text-slate-900">Tests the evidence supports</p>
          {tests.map((c, i) => (
            <p key={i} className="mt-1 text-slate-800">
              {c.text}
              <Cite numbers={c.citations} sources={sources} />
            </p>
          ))}
        </div>
      ) : null}

      {sources.length ? (
        <div className="text-sm">
          <p className="font-semibold text-slate-900">Sources</p>
          <ol className="mt-1 space-y-0.5">
            {sources.map((s) => (
              <li key={s.n} className="text-slate-700">
                [{s.n}]{" "}
                {s.url ? (
                  <a href={s.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-blue-700 hover:underline">
                    {s.title} <ExternalLink size={12} aria-hidden="true" />
                  </a>
                ) : (
                  s.title
                )}{" "}
                <span className="text-xs text-slate-500">(StatPearls)</span>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
      {data.disclaimer ? <p className="text-xs text-slate-500">{data.disclaimer}</p> : null}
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
      {isLoading ? (
        <p className="text-sm text-slate-500" aria-busy="true">
          Searching StatPearls and asking MedGemma. About 30–60 seconds when the model is running; the first review after a pause can take several minutes while the cloud GPU starts.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">
          The evidence review failed: {error.message || "request failed"}. The model&apos;s report above is unaffected.
        </p>
      ) : null}
      {review && !isLoading ? <Result data={review} /> : null}
    </div>
  );
}

