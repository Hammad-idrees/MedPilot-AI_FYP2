import { useRef, useState } from "react";

export function MedicationsTagInput({ medications, onChange }) {
  const [inputValue, setInputValue] = useState("");
  const inputRef = useRef(null);

  const addMed = (raw) => {
    const name = raw.trim();
    if (!name) return;
    if (medications.some((m) => m.toLowerCase() === name.toLowerCase())) {
      setInputValue("");
      return;
    }
    onChange([...medications, name]);
    setInputValue("");
  };

  const removeMed = (idx) => onChange(medications.filter((_, i) => i !== idx));

  const handleKeyDown = (e) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      addMed(inputValue);
    } else if (
      e.key === "Backspace" &&
      inputValue === "" &&
      medications.length > 0
    ) {
      removeMed(medications.length - 1);
    }
  };

  return (
    <div className="md:col-span-2">
      <label className="mb-1.5 block text-sm font-semibold text-slate-700">
        Existing Medications
        <span className="ml-1.5 text-xs font-normal text-slate-500">
          (optional)
        </span>
      </label>

      <div
        onClick={() => inputRef.current?.focus()}
        className="min-h-[44px] w-full cursor-text rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-sm transition-colors focus-within:border-blue-400 focus-within:ring-2 focus-within:ring-blue-100"
      >
        <div className="flex flex-wrap gap-1.5">
          {medications.map((med, i) => (
            <span
              key={i}
              className="flex items-center gap-1 rounded-lg bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700 ring-1 ring-blue-100"
            >
              {med}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  removeMed(i);
                }}
                className="ml-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full text-blue-400 transition hover:bg-blue-200 hover:text-blue-700"
                aria-label={`Remove ${med}`}
              >
                <svg
                  className="h-2.5 w-2.5"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={3}
                    d="M6 18L18 6M6 6l12 12"
                  />
                </svg>
              </button>
            </span>
          ))}

          <input
            ref={inputRef}
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={handleKeyDown}
            onBlur={() => addMed(inputValue)}
            placeholder={
              medications.length === 0
                ? "Type a medication name and press Enter…"
                : "Add another…"
            }
            className="min-w-[180px] flex-1 bg-transparent text-sm text-slate-800 placeholder-slate-400 outline-none"
          />
        </div>
      </div>

      <p className="mt-1.5 text-[11px] text-slate-500">
        Press{" "}
        <kbd className="rounded border border-slate-200 bg-slate-50 px-1 py-0.5 text-[10px] font-mono">
          Enter
        </kbd>{" "}
        or{" "}
        <kbd className="rounded border border-slate-200 bg-slate-50 px-1 py-0.5 text-[10px] font-mono">
          ,
        </kbd>{" "}
        to add · Backspace to remove last
      </p>
    </div>
  );
}
