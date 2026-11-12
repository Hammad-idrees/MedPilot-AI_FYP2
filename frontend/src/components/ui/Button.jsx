export function Button({
  children,
  type = "button",
  variant = "primary",
  className = "",
  disabled,
  ...props
}) {
  const base =
    "inline-flex items-center justify-center rounded-lg px-4 py-2 text-sm font-semibold transition focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-offset-[color:var(--bg)] disabled:opacity-60 disabled:cursor-not-allowed";

  const variants = {
    primary:
      "bg-[color:var(--primary)] text-white hover:bg-[color:var(--primary-hover)] focus:ring-[color:var(--primary)]",
    secondary:
      "bg-white text-[color:var(--text)] border border-[color:var(--border)] hover:bg-[color:var(--bg)] focus:ring-[color:var(--primary)]",
    danger:
      "bg-[color:var(--error)] text-white hover:brightness-95 focus:ring-[color:var(--error)]",
  };

  return (
    <button
      type={type}
      className={`${base} ${variants[variant] || variants.primary} ${className}`}
      disabled={disabled}
      {...props}
    >
      {children}
    </button>
  );
}

