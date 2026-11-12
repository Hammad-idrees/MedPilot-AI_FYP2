import { parseNumberInput, toggleOption } from "../utils/flow";

const choiceClass = (selected) =>
  [
    "flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 text-sm transition",
    selected ? "border-blue-500 bg-blue-50 text-blue-900" : "border-slate-200 bg-white text-slate-700 hover:border-blue-300",
  ].join(" ");

function RadioOption({ name, value, label, checked, onChange }) {
  return (
    <label className={choiceClass(checked)}>
      <input type="radio" name={name} value={value} checked={checked} onChange={() => onChange(value)} className="h-4 w-4" />
      <span>{label}</span>
    </label>
  );
}

// One question, rendered by type. `value` is the current answer (undefined when unanswered); `onChange(undefined)`
// clears it.
export function QuestionInput({ question, value, onChange }) {
  return (
    <fieldset className="space-y-3">
      <legend className="text-base font-semibold text-slate-900">{question.text}</legend>

      {question.type === "yesno" ? (
        <div className="grid grid-cols-2 gap-3">
          <RadioOption name={question.id} value="yes" label="Yes" checked={value === "yes"} onChange={onChange} />
          <RadioOption name={question.id} value="no" label="No" checked={value === "no"} onChange={onChange} />
        </div>
      ) : null}

      {question.type === "choice" ? (
        <div className="space-y-2">
          {question.options.map((o) => (
            <RadioOption key={o.value} name={question.id} value={o.value} label={o.label} checked={value === o.value} onChange={onChange} />
          ))}
        </div>
      ) : null}

      {question.type === "multi" ? (
        <div className="space-y-2">
          {question.options.map((o) => {
            const checked = Array.isArray(value) && value.includes(o.value);
            return (
              <label key={o.value} className={choiceClass(checked)}>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => onChange(toggleOption(question, value, o.value))}
                  className="h-4 w-4"
                />
                <span>{o.label}</span>
              </label>
            );
          })}
        </div>
      ) : null}

      {question.type === "number" ? (
        <div className="flex items-center gap-3">
          <input
            type="number"
            inputMode="decimal"
            aria-label={question.text}
            min={question.min}
            max={question.max}
            step={question.step ?? 1}
            value={value ?? ""}
            onChange={(e) => onChange(parseNumberInput(e.target.value))}
            className="w-32 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
          />
          <span className="text-sm text-slate-500">{question.unit}</span>
          <span className="text-xs text-slate-500">
            ({question.min} to {question.max})
          </span>
        </div>
      ) : null}
    </fieldset>
  );
}
