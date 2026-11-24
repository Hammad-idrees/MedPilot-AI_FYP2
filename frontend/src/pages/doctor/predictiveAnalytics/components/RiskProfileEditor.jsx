import { useState } from "react";
import { Panel } from "./riskUi";
import { formatDate } from "./riskFormat";
import { PROFILE_FIELD_DEFS, changesFromDraft, draftFromProfile } from "./riskProfileFields";

const fieldCls =
  "w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100";

function ProfileField({ field, value, error, onChange }) {
  const id = `profile-${field.key}`;
  const hintId = `${id}-hint`;
  const describedBy = error ? `${hintId} ${id}-error` : hintId;

  return (
    <div>
      <label htmlFor={id} className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
        {field.label} {field.unit ? <span className="font-medium normal-case text-slate-500">({field.unit})</span> : null}
      </label>
      {field.type === "choice" ? (
        <select id={id} className={`${fieldCls} mt-1`} value={value} onChange={(e) => onChange(field.key, e.target.value)} aria-describedby={describedBy}>
          <option value="">Not recorded</option>
          {field.options.map((o) => (
            <option key={String(o.value)} value={String(o.value)}>
              {o.label}
            </option>
          ))}
        </select>
      ) : (
        <input
          id={id}
          type="number"
          inputMode="decimal"
          min={field.min}
          max={field.max}
          step={field.step}
          className={`${fieldCls} mt-1`}
          value={value}
          placeholder="Not recorded"
          onChange={(e) => onChange(field.key, e.target.value)}
          aria-invalid={error ? "true" : undefined}
          aria-describedby={describedBy}
        />
      )}
      <p id={hintId} className="mt-0.5 text-[11px] text-slate-500">
        {field.usedFor}
      </p>
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-[11px] font-semibold text-red-700">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function ProfileForm({ stored, onSave, isSaving, saveError }) {
  const initial = draftFromProfile(stored.profile);
  const [draft, setDraft] = useState(initial);
  const [errors, setErrors] = useState({});
  const [saved, setSaved] = useState(false);

  const dirty = PROFILE_FIELD_DEFS.some((f) => draft[f.key] !== initial[f.key]);

  const change = (key, value) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setSaved(false);
  };

  const submit = async (event) => {
    event.preventDefault();
    const { changes, errors: found } = changesFromDraft(draft);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    setSaved(await onSave(changes));
  };

  const status = saved
    ? "Saved. Run a new assessment to update the published scores."
    : stored.updatedAt
      ? `Last saved ${formatDate(stored.updatedAt)}`
      : "Nothing recorded yet";

  return (
    <form onSubmit={submit} noValidate aria-label="Risk profile">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {PROFILE_FIELD_DEFS.map((field) => (
          <ProfileField key={field.key} field={field} value={draft[field.key]} error={errors[field.key]} onChange={change} />
        ))}
      </div>

      {saveError ? (
        <p role="alert" className="mt-4 text-sm font-semibold text-red-700">
          {saveError}
        </p>
      ) : null}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p role="status" className="text-xs text-slate-500">
          {status}
        </p>
        <button
          type="submit"
          disabled={!dirty || isSaving}
          className="rounded-xl bg-blue-600 px-5 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isSaving ? "Saving…" : "Save risk profile"}
        </button>
      </div>
    </form>
  );
}

export function RiskProfileEditor({ profile }) {
  if (!profile) return null;
  const { data, isLoading, error } = profile;

  return (
    <Panel id="risk-profile" title="Risk profile">
      <p className="mb-4 text-xs text-slate-500">
        Risk factors the record does not hold otherwise. They are used only by the published scores shown with the results, and are never sent to
        the model. Leave a field as &quot;Not recorded&quot; when you do not know: it is then listed as missing rather than assumed to be &quot;no&quot;.
      </p>
      {isLoading && !data ? (
        <div className="h-24 animate-pulse rounded-xl bg-slate-100" />
      ) : error ? (
        <p role="alert" className="text-sm font-semibold text-red-700">
          {error}
        </p>
      ) : data ? (
        <ProfileForm key={`${data.patientId}-${data.updatedAt ?? "new"}`} stored={data} onSave={profile.save} isSaving={profile.isSaving} saveError={profile.saveError} />
      ) : null}
    </Panel>
  );
}
