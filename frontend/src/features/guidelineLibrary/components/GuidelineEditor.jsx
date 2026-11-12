import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";

const field =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100";

// lists are edited one item per line; sources as "Name | year"
const toLines = (items) => (items ?? []).join("\n");
const fromLines = (text) => text.split("\n").map((s) => s.trim()).filter(Boolean);
const sourcesToLines = (sources) => (sources ?? []).map((s) => `${s.name}${s.year ? ` | ${s.year}` : ""}`).join("\n");
const sourcesFromLines = (text) =>
  fromLines(text).map((line) => {
    const [name, year] = line.split("|").map((s) => s.trim());
    return { name, year: Number(year) || null };
  });

const emptyDrug = () => ({ drugName: "", dose: "", route: "Oral", frequency: "", duration: "", note: "" });
const emptyRegimen = (n) => ({ id: `regimen-${n}`, label: "", line: "first", when: "", drugs: [emptyDrug()], cautions: [] });

function Labelled({ label, hint, children }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-semibold text-slate-600">{label}</span>
      {children}
      {hint ? <span className="block text-[11px] text-slate-400">{hint}</span> : null}
    </label>
  );
}

function LinesField({ label, value, onChange, rows = 3, hint = "One per line" }) {
  const [text, setText] = useState(toLines(value));
  return (
    <Labelled label={label} hint={hint}>
      <textarea
        className={field}
        rows={rows}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          onChange(fromLines(e.target.value));
        }}
      />
    </Labelled>
  );
}

function RegimenEditor({ regimen, index, onChange, onRemove }) {
  const set = (patch) => onChange({ ...regimen, ...patch });
  const setDrug = (i, patch) => set({ drugs: regimen.drugs.map((d, j) => (j === i ? { ...d, ...patch } : d)) });
  return (
    <fieldset className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/50 p-4">
      <div className="flex items-center justify-between">
        <legend className="text-sm font-semibold text-slate-800">Regimen {index + 1}</legend>
        <button type="button" onClick={onRemove} className="inline-flex items-center gap-1 text-xs font-medium text-rose-700 hover:underline">
          <Trash2 size={13} aria-hidden="true" /> Remove
        </button>
      </div>
      <div className="grid gap-3 sm:grid-cols-[1fr_160px]">
        <Labelled label="Name">
          <input className={field} value={regimen.label} onChange={(e) => set({ label: e.target.value })} />
        </Labelled>
        <Labelled label="Line">
          <select className={field} value={regimen.line} onChange={(e) => set({ line: e.target.value })}>
            <option value="first">First line</option>
            <option value="alternative">Alternative</option>
            <option value="add-on">Add-on</option>
          </select>
        </Labelled>
      </div>
      <Labelled label="When to use it">
        <input className={field} value={regimen.when} onChange={(e) => set({ when: e.target.value })} />
      </Labelled>

      <div className="space-y-2">
        <p className="text-xs font-semibold text-slate-600">Drugs</p>
        {regimen.drugs.map((d, i) => (
          <div key={i} className="grid gap-2 rounded-lg bg-white p-2 ring-1 ring-slate-200 md:grid-cols-6">
            {[
              ["drugName", "Drug"],
              ["dose", "Dose (e.g. 500 mg)"],
              ["route", "Route"],
              ["frequency", "Frequency (e.g. Twice daily)"],
              ["duration", "Duration"],
            ].map(([key, placeholder]) => (
              <input key={key} aria-label={placeholder} placeholder={placeholder} className={field} value={d[key]} onChange={(e) => setDrug(i, { [key]: e.target.value })} />
            ))}
            <button
              type="button"
              onClick={() => set({ drugs: regimen.drugs.filter((_, j) => j !== i) })}
              className="rounded-lg text-xs font-medium text-rose-700 hover:bg-rose-50"
            >
              Remove drug
            </button>
            <input aria-label="Note" placeholder="Note (optional)" className={`${field} md:col-span-6`} value={d.note} onChange={(e) => setDrug(i, { note: e.target.value })} />
          </div>
        ))}
        <button type="button" onClick={() => set({ drugs: [...regimen.drugs, emptyDrug()] })} className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline">
          <Plus size={13} aria-hidden="true" /> Add drug
        </button>
      </div>
      <LinesField label="Cautions" value={regimen.cautions} onChange={(cautions) => set({ cautions })} rows={2} />
    </fieldset>
  );
}

/** Structured editing of a draft guideline. The server normalises and re-checks whatever is saved. */
export function GuidelineEditor({ content, onSave, onCancel, saving }) {
  const [draft, setDraft] = useState(() => structuredClone(content));
  const set = (patch) => setDraft((d) => ({ ...d, ...patch }));

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSave(draft);
      }}
    >
      <div className="grid gap-3 sm:grid-cols-[1fr_200px]">
        <Labelled label="Name">
          <input className={field} value={draft.name} onChange={(e) => set({ name: e.target.value })} />
        </Labelled>
        <Labelled label="Category">
          <input className={field} value={draft.category} onChange={(e) => set({ category: e.target.value })} />
        </Labelled>
      </div>
      <Labelled label="Summary">
        <textarea className={field} rows={3} value={draft.summary} onChange={(e) => set({ summary: e.target.value })} />
      </Labelled>

      <div className="grid gap-3 sm:grid-cols-2">
        <LinesField label="Matches diagnoses like (aliases)" value={draft.aliases} onChange={(aliases) => set({ aliases })} hint="One per line, lowercase" />
        <LinesField label="Never used when the diagnosis says (excludes)" value={draft.excludes} onChange={(excludes) => set({ excludes })} hint="e.g. severe, shock, pregnancy" />
      </div>
      <div className="flex flex-wrap items-center gap-4 text-sm">
        <Labelled label="Written for">
          <select
            className={field}
            value={draft.appliesTo?.sex ?? ""}
            onChange={(e) => set({ appliesTo: { ...draft.appliesTo, sex: e.target.value || undefined } })}
          >
            <option value="">Adults, any sex</option>
            <option value="FEMALE">Adult women only</option>
            <option value="MALE">Adult men only</option>
          </select>
        </Labelled>
        <label className="mt-5 inline-flex items-center gap-2 text-slate-700">
          <input
            type="checkbox"
            checked={Boolean(draft.appliesTo?.notPregnant)}
            onChange={(e) => set({ appliesTo: { ...draft.appliesTo, notPregnant: e.target.checked } })}
          />
          Not for use in pregnancy
        </label>
      </div>

      <div className="space-y-3">
        {draft.regimens.map((r, i) => (
          <RegimenEditor
            key={i}
            regimen={r}
            index={i}
            onChange={(next) => set({ regimens: draft.regimens.map((x, j) => (j === i ? next : x)) })}
            onRemove={() => set({ regimens: draft.regimens.filter((_, j) => j !== i) })}
          />
        ))}
        <button
          type="button"
          onClick={() => set({ regimens: [...draft.regimens, emptyRegimen(draft.regimens.length + 1)] })}
          className="inline-flex items-center gap-1 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50"
        >
          <Plus size={15} aria-hidden="true" /> Add regimen
        </button>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <LinesField label="Non-drug measures" value={draft.nonDrug} onChange={(nonDrug) => set({ nonDrug })} />
        <LinesField label="Monitoring" value={draft.monitoring} onChange={(monitoring) => set({ monitoring })} />
      </div>
      <LinesField label="Red flags" value={draft.redFlags} onChange={(redFlags) => set({ redFlags })} />
      <div className="grid gap-3 sm:grid-cols-[200px_1fr]">
        <Labelled label="Follow-up interval">
          <input className={field} value={draft.followUp?.interval ?? ""} onChange={(e) => set({ followUp: { ...draft.followUp, interval: e.target.value } })} />
        </Labelled>
        <Labelled label="Follow-up note">
          <input className={field} value={draft.followUp?.note ?? ""} onChange={(e) => set({ followUp: { ...draft.followUp, note: e.target.value } })} />
        </Labelled>
      </div>
      <SourcesField value={draft.sources} onChange={(sources) => set({ sources })} />

      <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-4">
        <button type="submit" disabled={saving} className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60">
          {saving ? "Saving and re-checking…" : "Save and re-check"}
        </button>
        <button type="button" onClick={onCancel} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">
          Cancel
        </button>
      </div>
    </form>
  );
}

function SourcesField({ value, onChange }) {
  const [text, setText] = useState(sourcesToLines(value));
  return (
    <Labelled label="Sources" hint='One per line, as "Guideline name | year"'>
      <textarea
        className={field}
        rows={3}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          onChange(sourcesFromLines(e.target.value));
        }}
      />
    </Labelled>
  );
}
