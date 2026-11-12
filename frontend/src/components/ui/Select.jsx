export function Select({
  label,
  id,
  value,
  onChange,
  options,
  placeholder = "Select...",
  error,
  required,
}) {
  const selectId =
    id || label?.toLowerCase()?.replace(/\s+/g, "-") || undefined;

  return (
    <div className="space-y-1.5">
      {label ? (
        <label
          htmlFor={selectId}
          className="text-sm font-medium text-(--text)"
        >
          {label}{" "}
          {required ? <span className="text-(--error)">*</span> : null}
        </label>
      ) : null}

      <select
        id={selectId}
        value={value}
        onChange={onChange}
        aria-invalid={Boolean(error)}
        className={[
          "w-full rounded-lg border bg-white px-3 py-2 text-sm text-(--text) outline-none transition",
          error
            ? "border-(--error) focus:ring-2 focus:ring-(--error)"
            : "border-(--border) focus:ring-2 focus:ring-(--primary)",
        ].join(" ")}
      >
        <option value="" disabled>
          {placeholder}
        </option>
        {options?.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>

      {error ? <p className="text-xs text-(--error)">{error}</p> : null}
    </div>
  );
}

