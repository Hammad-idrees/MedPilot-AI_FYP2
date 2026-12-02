import { useMemo, useState } from "react";
import { Alert } from "../../../../components/ui/Alert";
import { Button } from "../../../../components/ui/Button";
import { CONDITION_LABELS, buildChange, draftFromSettings } from "../../../../features/predictive/settingsDraft";

const inputClass =
  "w-24 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100";

function PercentField({ id, label, value, onChange, hint }) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-[12px] font-medium text-slate-600">{label}</label>
      <div className="flex items-center gap-1.5">
        <input id={id} className={inputClass} inputMode="numeric" value={value} onChange={onChange} aria-describedby={`${id}-hint`} />
        <span className="text-sm text-slate-500">%</span>
      </div>
      <p id={`${id}-hint`} className="text-[11px] text-slate-500">{hint}</p>
    </div>
  );
}

function BandsFieldset({ draft, limits, onBand }) {
  const { mediumFrom, highFrom, minGap } = limits.bands;
  const pct = (v) => Math.round(v * 100);
  return (
    <fieldset className="space-y-4 rounded-xl border border-slate-200 p-4">
      <legend className="px-1 text-sm font-bold text-slate-800">Model score bands</legend>
      <p className="text-xs text-slate-500">
        A model score at or above the first value is medium; at or above the second is high. These bands move only the model&apos;s own category. A guideline or published-score result is never
        made less severe by them: the more severe of the two is always shown.
      </p>
      {Object.keys(CONDITION_LABELS).map((key) => (
        <div key={key} className="grid gap-3 sm:grid-cols-[10rem_1fr_1fr] sm:items-start">
          <p className="pt-6 text-sm font-semibold text-slate-700">{CONDITION_LABELS[key]}</p>
          <PercentField
            id={`${key}-medium`}
            label={`${CONDITION_LABELS[key]}: medium from`}
            value={draft.bands[key].mediumFrom}
            onChange={onBand(key, "mediumFrom")}
            hint={`Allowed ${pct(mediumFrom.min)} to ${pct(mediumFrom.max)}. Default 30.`}
          />
          <PercentField
            id={`${key}-high`}
            label={`${CONDITION_LABELS[key]}: high from`}
            value={draft.bands[key].highFrom}
            onChange={onBand(key, "highFrom")}
            hint={`Allowed ${pct(highFrom.min)} to ${pct(highFrom.max)}, and at least ${pct(minGap)} above the medium value. Default 60.`}
          />
        </div>
      ))}
    </fieldset>
  );
}

function IntervalsFieldset({ draft, limits, settings, onInterval }) {
  return (
    <fieldset className="space-y-3 rounded-xl border border-slate-200 p-4">
      <legend className="px-1 text-sm font-bold text-slate-800">Care-gap check intervals</legend>
      <p className="text-xs text-slate-500">
        The longest gap between two results before a check counts as overdue. Leave empty for the default. Between {limits.careGapDays.min} days and twice the default (never above {limits.careGapDays.max}).
        The HbA1c rule still uses 91 days when the last value is 7% or more.
      </p>
      {limits.careGapRules.map((rule) => (
        <div key={rule.ruleId} className="grid gap-2 sm:grid-cols-[1fr_8rem] sm:items-center">
          <label htmlFor={`interval-${rule.ruleId}`} className="text-sm text-slate-700">
            <span className="font-semibold">{rule.ruleId}</span>
            <span className="ml-2 text-[11px] text-slate-500">default {rule.defaultDays} days, up to {rule.maxDays}{settings.careGapIntervals[rule.ruleId] ? `, now ${settings.careGapIntervals[rule.ruleId]}` : ""}</span>
          </label>
          <input
            id={`interval-${rule.ruleId}`}
            className={inputClass}
            inputMode="numeric"
            placeholder={String(rule.defaultDays)}
            value={draft.intervals[rule.ruleId] ?? ""}
            onChange={onInterval(rule.ruleId)}
          />
        </div>
      ))}
    </fieldset>
  );
}

export function SettingsForm({ settings, save, isSaving, error, errors, savedVersion }) {
  const rules = settings.limits.careGapRules;
  const [draft, setDraft] = useState(() => draftFromSettings(settings, rules));
  const [localProblems, setLocalProblems] = useState([]);
  const { limits } = settings;

  const built = useMemo(() => buildChange(settings, draft), [settings, draft]);
  const reasonOk = draft.reason.trim().length >= limits.reasonLength.min;

  const edit = (updater) => setDraft((current) => updater(current));
  const onBand = (key, field) => (event) => edit((d) => ({ ...d, bands: { ...d.bands, [key]: { ...d.bands[key], [field]: event.target.value } } }));
  const onInterval = (ruleId) => (event) => edit((d) => ({ ...d, intervals: { ...d.intervals, [ruleId]: event.target.value } }));

  const submit = async (event) => {
    event.preventDefault();
    setLocalProblems(built.problems);
    if (!built.change) return;
    const saved = await save({ ...built.change, reason: draft.reason.trim(), expectedVersion: settings.version });
    if (saved) setDraft((d) => ({ ...d, reason: "" }));
  };

  return (
    <form onSubmit={submit} className="space-y-4" aria-label="Predictive settings">
      <BandsFieldset draft={draft} limits={limits} onBand={onBand} />
      <IntervalsFieldset draft={draft} limits={limits} settings={settings} onInterval={onInterval} />

      <fieldset className="rounded-xl border border-slate-200 p-4">
        <legend className="px-1 text-sm font-bold text-slate-800">Outcome follow-up window</legend>
        <label htmlFor="followUpWindowDays" className="block text-[12px] font-medium text-slate-600">Days before an assessment is checked against later results</label>
        <input id="followUpWindowDays" className={`${inputClass} mt-1`} inputMode="numeric" value={draft.followUpWindowDays} onChange={(e) => edit((d) => ({ ...d, followUpWindowDays: e.target.value }))} />
        <p className="mt-1 text-[11px] text-slate-500">Allowed {limits.followUpWindowDays.min} to {limits.followUpWindowDays.max} days. Default 90.</p>
      </fieldset>

      <div className="space-y-1">
        <label htmlFor="settings-reason" className="block text-sm font-bold text-slate-800">Reason for the change (required)</label>
        <textarea
          id="settings-reason"
          rows={2}
          maxLength={limits.reasonLength.max}
          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
          value={draft.reason}
          onChange={(e) => edit((d) => ({ ...d, reason: e.target.value }))}
        />
        <p className="text-[11px] text-slate-500">Kept in the change history with your name and the time.</p>
      </div>

      {localProblems.length > 0 && (
        <Alert tone="error" title="Check these entries">
          <ul className="list-disc pl-4">{localProblems.map((p) => <li key={p}>{p}</li>)}</ul>
        </Alert>
      )}
      {error && (
        <Alert tone="error" title="The settings were not saved">
          {errors.length > 0 ? <ul className="list-disc pl-4">{errors.map((e) => <li key={e.message}>{e.message}</li>)}</ul> : error}
        </Alert>
      )}
      {savedVersion != null && !error && <Alert tone="success" title={`Saved as version ${savedVersion}`}>New assessments use these settings now. Earlier assessments keep the version they were made under.</Alert>}

      <div className="flex items-center gap-3">
        <Button type="submit" disabled={isSaving || !reasonOk || !built.change}>{isSaving ? "Saving…" : "Save settings"}</Button>
        {!built.change && <span className="text-xs text-slate-500">Change a value to save.</span>}
        {built.change && !reasonOk && <span className="text-xs text-slate-500">Enter a reason to save.</span>}
      </div>
    </form>
  );
}
