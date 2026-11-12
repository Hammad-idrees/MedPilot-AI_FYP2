export function Input({
  label,
  id,
  type = "text",
  value,
  onChange,
  placeholder,
  error,
  autoComplete,
  required,
  ...props
}) {
  const inputId = id || label?.toLowerCase()?.replace(/\s+/g, "-") || undefined;

  return (
    <div className="space-y-1.5">
      {label ? (
        <label
          htmlFor={inputId}
          className="text-sm font-medium text-(--text)"
        >
          {label} {required ? <span className="text-(--error)">*</span> : null}
        </label>
      ) : null}

      <input
        id={inputId}
        type={type}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        autoComplete={autoComplete}
        aria-invalid={Boolean(error)}
        className={[
          "w-full rounded-lg border bg-white px-3 py-2 text-sm text-(--text) outline-none transition",
          "placeholder:text-(--muted)",
          error
            ? "border-(--error) focus:ring-2 focus:ring-(--error)"
            : "border-(--border) focus:ring-2 focus:ring-(--primary)",
        ].join(" ")}
        {...props}
      />

      {error ? (
        <p className="text-xs text-(--error)">{error}</p>
      ) : null}
    </div>
  );
}

