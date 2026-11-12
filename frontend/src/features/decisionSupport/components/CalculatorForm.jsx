import { useState } from "react";
import { Button } from "../../../components/ui/Button";

const fieldClass =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100";

const CHOICE_LABELS = { MALE: "Male", FEMALE: "Female", white: "White", african_american: "African American", other: "Other (South Asian, Arab, Hispanic, East Asian...)" };

const toForm = (spec, prefill = {}, hints = {}) =>
  Object.fromEntries(
    spec.map((field) => {
      if (field.type === "boolean") return [field.name, Boolean(hints[field.name])];
      const v = prefill[field.name];
      return [field.name, v === undefined || v === null ? "" : String(v)];
    }),
  );

const toPayload = (spec, form) =>
  Object.fromEntries(
    spec
      .filter((field) => field.type === "boolean" || form[field.name] !== "")
      .map((field) => [field.name, field.type === "number" ? Number(form[field.name]) : form[field.name]]),
  );

/**
 * Inputs for one calculator, described by the server (name, label, unit, range, type).
 * `prefill` and `hints` come from the patient's record; the doctor can change every value.
 * Remount with a new `key` when the calculator or patient changes.
 */
export function CalculatorForm({ calculator, prefill, hints, busy, onSubmit }) {
  const [form, setForm] = useState(() => toForm(calculator.inputs, prefill, hints));
  const set = (name) => (e) => setForm((f) => ({ ...f, [name]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));

  const submit = (e) => {
    e.preventDefault();
    onSubmit(toPayload(calculator.inputs, form));
  };

  return (
    <form onSubmit={submit} className="space-y-4" aria-label={calculator.name}>
      <div className="grid gap-3 sm:grid-cols-2">
        {calculator.inputs
          .filter((f) => f.type !== "boolean")
          .map((field) => (
            <label key={field.name} className="space-y-1">
              <span className="text-[12px] font-medium text-slate-600">
                {field.label}
                {field.unit ? ` (${field.unit})` : ""}
                {prefill?.[field.name] !== undefined ? <span className="ml-1 text-blue-600">from record</span> : null}
              </span>
              {field.type === "choice" ? (
                <select className={fieldClass} value={form[field.name]} onChange={set(field.name)} required>
                  <option value="">Choose</option>
                  {field.options.map((o) => (
                    <option key={o} value={o}>
                      {CHOICE_LABELS[o] ?? o}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  className={fieldClass}
                  type="number"
                  step="any"
                  min={field.min}
                  max={field.max}
                  value={form[field.name]}
                  onChange={set(field.name)}
                  required
                />
              )}
            </label>
          ))}
      </div>

      {calculator.inputs.some((f) => f.type === "boolean") ? (
        <fieldset className="space-y-2">
          <legend className="text-[12px] font-medium text-slate-600">Tick what applies</legend>
          {calculator.inputs
            .filter((f) => f.type === "boolean")
            .map((field) => (
              <label key={field.name} className="flex items-start gap-2 text-sm text-slate-700">
                <input type="checkbox" className="mt-1" checked={form[field.name]} onChange={set(field.name)} />
                <span>
                  {field.label}
                  {hints?.[field.name] ? <span className="ml-1 text-xs text-blue-600">suggested by the record: please confirm</span> : null}
                </span>
              </label>
            ))}
        </fieldset>
      ) : null}

      <Button type="submit" disabled={busy}>
        {busy ? "Calculating..." : "Calculate"}
      </Button>
    </form>
  );
}
