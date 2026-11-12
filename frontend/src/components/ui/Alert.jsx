export function Alert({ tone = "error", title, children }) {
  const tones = {
    error: {
      wrap: "border-[color:var(--error)] bg-[color:var(--critical-bg)]",
      title: "text-[color:var(--error)]",
      body: "text-[color:var(--text)]",
    },
    warning: {
      wrap: "border-[color:var(--warning)] bg-[color:var(--warning-bg)]",
      title: "text-[color:var(--warning)]",
      body: "text-[color:var(--text)]",
    },
    info: {
      wrap: "border-[color:var(--info)] bg-[color:var(--badge)]",
      title: "text-[color:var(--info)]",
      body: "text-[color:var(--text)]",
    },
    success: {
      wrap: "border-[color:var(--success)] bg-[color:var(--success-bg)]",
      title: "text-[color:var(--success)]",
      body: "text-[color:var(--text)]",
    },
  };

  const t = tones[tone] || tones.error;

  return (
    <div className={`rounded-lg border p-3 ${t.wrap}`}>
      {title ? <div className={`text-sm font-semibold ${t.title}`}>{title}</div> : null}
      <div className={`mt-1 text-sm ${t.body}`}>{children}</div>
    </div>
  );
}

