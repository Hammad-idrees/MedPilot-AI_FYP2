import { useState } from "react";
import { AlertTriangle, CheckCircle2, Pencil, ShieldCheck, XCircle } from "lucide-react";
import { Alert } from "../../../components/ui/Alert";
import { useAuth } from "../../auth/context/AuthContext";
import { approveVersion, rejectVersion, retireVersion, updateDraft } from "../services/guidelineLibraryService";
import { GuidelineEditor } from "./GuidelineEditor";
import { GuidelinePreview } from "./GuidelinePreview";
import { StatusChip } from "./StatusChip";

const fmt = (d) => (d ? new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—");

function Checks({ validation }) {
  const errors = validation?.errors ?? [];
  const warnings = validation?.warnings ?? [];
  return (
    <section aria-label="Automatic checks" className="space-y-2">
      {errors.length === 0 ? (
        <p className="flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-800 ring-1 ring-inset ring-emerald-200">
          <CheckCircle2 size={16} aria-hidden="true" /> Passes the automatic checks
        </p>
      ) : (
        <div className="rounded-xl bg-rose-50 px-4 py-3 ring-1 ring-inset ring-rose-200">
          <p className="flex items-center gap-2 text-sm font-semibold text-rose-800">
            <XCircle size={16} aria-hidden="true" /> {errors.length} problem{errors.length === 1 ? "" : "s"} to fix before it can be approved
          </p>
          <ul className="mt-1 list-disc space-y-0.5 pl-6 text-sm text-rose-900">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      )}
      {warnings.length ? (
        <div className="rounded-xl bg-amber-50 px-4 py-3 ring-1 ring-inset ring-amber-200">
          <p className="flex items-center gap-2 text-sm font-semibold text-amber-900">
            <AlertTriangle size={16} aria-hidden="true" /> {warnings.length} warning{warnings.length === 1 ? "" : "s"} the reviewer must acknowledge
          </p>
          <ul className="mt-1 list-disc space-y-0.5 pl-6 text-sm text-amber-900">
            {warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function ReviewActions({ version, onChanged }) {
  const { token } = useAuth();
  const [note, setNote] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);
  const [months, setMonths] = useState(12);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const warnings = version.validation?.warnings ?? [];
  const blocked = !version.validation?.ok;

  const act = async (call) => {
    setBusy(true);
    setError(null);
    try {
      onChanged((await call()).version);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Review" className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
      <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
        <ShieldCheck size={16} className="text-blue-700" aria-hidden="true" /> Your review
      </h4>
      <p className="text-xs text-slate-500">
        Check every regimen, dose and caution against the cited sources. Approving publishes it: doctors will see it, labelled with your name and the
        date.
      </p>
      <textarea
        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
        rows={2}
        placeholder="Review note (required to reject): what you checked or why it is rejected"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <div className="flex flex-wrap items-center gap-4 text-sm text-slate-700">
        <label className="inline-flex items-center gap-2">
          Review again in
          <select className="rounded-lg border border-slate-200 bg-white px-2 py-1" value={months} onChange={(e) => setMonths(Number(e.target.value))}>
            {[6, 12, 24].map((m) => (
              <option key={m} value={m}>
                {m} months
              </option>
            ))}
          </select>
        </label>
        {warnings.length ? (
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" checked={acknowledged} onChange={(e) => setAcknowledged(e.target.checked)} />I have checked the {warnings.length} warning
            {warnings.length === 1 ? "" : "s"} above
          </label>
        ) : null}
      </div>
      {error ? (
        <Alert tone="error" title="Not saved">
          {error.message}
        </Alert>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy || blocked || (warnings.length > 0 && !acknowledged)}
          onClick={() => act(() => approveVersion(token, version.id, { reviewNote: note || null, acknowledgeWarnings: acknowledged, reviewDueMonths: months }))}
          className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Approve and publish
        </button>
        <button
          type="button"
          disabled={busy || note.trim().length < 5}
          onClick={() => act(() => rejectVersion(token, version.id, note))}
          className="rounded-xl border border-rose-300 px-4 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          Reject
        </button>
      </div>
    </section>
  );
}

function RetireAction({ version, onChanged }) {
  const { token } = useAuth();
  const [note, setNote] = useState("");
  const [error, setError] = useState(null);
  return (
    <section className="space-y-2 rounded-2xl border border-slate-200 p-4">
      <h4 className="text-sm font-semibold text-slate-900">Take out of use</h4>
      <input
        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
        placeholder="Reason (e.g. superseded by a newer guideline)"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      {error ? <p className="text-sm text-rose-700">{error.message}</p> : null}
      <button
        type="button"
        disabled={note.trim().length < 5}
        onClick={async () => {
          try {
            onChanged((await retireVersion(token, version.id, note)).version);
          } catch (e) {
            setError(e);
          }
        }}
        className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
      >
        Retire this version
      </button>
    </section>
  );
}

/** One guideline version: who made it, the automatic checks, the content, and the review actions its status allows. */
export function GuidelineVersionDetail({ version, onChanged }) {
  const { token } = useAuth();
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const isDraft = version.status === "DRAFT";

  const save = async (content) => {
    setSaving(true);
    setError(null);
    try {
      onChanged((await updateDraft(token, version.id, content)).version);
      setEditing(false);
    } catch (e) {
      setError(e);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-lg font-semibold text-slate-900">{version.name}</h3>
            <StatusChip status={version.status} />
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Version {version.version} · {version.origin === "AI" ? `drafted by AI (${version.aiModel}) for Dr ${version.draftedBy}` : `revision started by Dr ${version.draftedBy}`} ·{" "}
            {fmt(version.createdAt)}
            {version.reviewedBy ? ` · reviewed by Dr ${version.reviewedBy} on ${fmt(version.reviewedAt)}` : ""}
            {version.reviewDueAt && version.status === "PUBLISHED" ? ` · re-review due ${fmt(version.reviewDueAt)}` : ""}
          </p>
        </div>
        {isDraft && !editing ? (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Pencil size={14} aria-hidden="true" /> Edit draft
          </button>
        ) : null}
      </header>

      {version.reviewNote ? (
        <p className="rounded-xl bg-slate-50 px-4 py-2.5 text-sm text-slate-700">
          <span className="font-semibold">Review note:</span> {version.reviewNote}
        </p>
      ) : null}
      {version.requestNote ? <p className="whitespace-pre-line text-xs text-slate-500">{version.requestNote}</p> : null}

      <Checks validation={version.validation} />
      {error ? (
        <Alert tone="error" title="Could not save">
          {error.message}
        </Alert>
      ) : null}

      {editing ? (
        <GuidelineEditor content={version.content} onSave={save} onCancel={() => setEditing(false)} saving={saving} />
      ) : (
        <GuidelinePreview content={version.content} />
      )}

      {isDraft && !editing ? <ReviewActions version={version} onChanged={onChanged} /> : null}
      {version.status === "PUBLISHED" ? <RetireAction version={version} onChanged={onChanged} /> : null}
    </div>
  );
}
