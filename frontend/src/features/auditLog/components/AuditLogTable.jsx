const ACTION_STYLES = {
  READ: "bg-slate-100 text-slate-700 ring-slate-200",
  WRITE: "bg-blue-50 text-blue-700 ring-blue-200",
  DENIED: "bg-rose-50 text-rose-700 ring-rose-200",
  LOGIN_SUCCESS: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  LOGIN_FAILED: "bg-amber-50 text-amber-800 ring-amber-200",
  LOGIN_LOCKED: "bg-rose-50 text-rose-700 ring-rose-200",
};

export const AUDIT_ACTIONS = Object.keys(ACTION_STYLES);

const fmtTime = (iso) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "medium" });

export function AuditLogTable({ logs }) {
  if (!logs.length) {
    return <div className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">No matching entries.</div>;
  }

  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full min-w-[720px] text-left text-sm">
        <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500">
          <tr>
            <th className="px-3 py-2.5">When</th>
            <th className="px-3 py-2.5">Who</th>
            <th className="px-3 py-2.5">Action</th>
            <th className="px-3 py-2.5">Route</th>
            <th className="px-3 py-2.5">Patient</th>
            <th className="px-3 py-2.5">Status</th>
            <th className="px-3 py-2.5">IP</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {logs.map((log) => (
            <tr key={log.id} className="align-top hover:bg-slate-50/70">
              <td className="whitespace-nowrap px-3 py-2 text-slate-600">{fmtTime(log.createdAt)}</td>
              <td className="px-3 py-2">
                {log.userName ? (
                  <>
                    <div className="font-medium text-slate-800">{log.userName}</div>
                    <div className="text-[11px] text-slate-500">{log.userRole?.replace("_", " ")}</div>
                  </>
                ) : (
                  <span className="text-slate-500">anonymous</span>
                )}
              </td>
              <td className="px-3 py-2">
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${ACTION_STYLES[log.action] || ACTION_STYLES.READ}`}>
                  {log.action.replace("_", " ")}
                </span>
              </td>
              <td className="px-3 py-2 font-mono text-xs text-slate-700">
                <span className="text-slate-500">{log.method}</span> {log.route}
              </td>
              <td className="px-3 py-2 text-slate-600">{log.patientId ? `#${log.patientId}` : "-"}</td>
              <td className="px-3 py-2 text-slate-600">{log.statusCode}</td>
              <td className="px-3 py-2 font-mono text-xs text-slate-500">{log.ip || "-"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
