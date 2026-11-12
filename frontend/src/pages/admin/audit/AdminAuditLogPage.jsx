import { useState } from "react";
import { AppShell } from "../../../layouts/AppShell";
import { Alert } from "../../../components/ui/Alert";
import { Button } from "../../../components/ui/Button";
import { AuditLogTable, AUDIT_ACTIONS } from "../../../features/auditLog/components/AuditLogTable";
import { useAuditLogs } from "../../../features/auditLog/hooks/useAuditLogs";

const PAGE_SIZE = 50;
const EMPTY_FILTERS = { action: "", patientId: "", userId: "", from: "", to: "" };

const fieldClass =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100";

function Field({ label, children }) {
  return (
    <label className="space-y-1">
      <span className="text-[12px] font-medium text-slate-600">{label}</span>
      {children}
    </label>
  );
}

export function AdminAuditLogPage() {
  const [draft, setDraft] = useState(EMPTY_FILTERS);
  const [applied, setApplied] = useState(EMPTY_FILTERS);
  const [page, setPage] = useState(1);
  const { data, isLoading, error, reload } = useAuditLogs({ ...applied, page, limit: PAGE_SIZE });

  const set = (key) => (e) => setDraft((d) => ({ ...d, [key]: e.target.value }));
  const apply = (e) => {
    e.preventDefault();
    setPage(1);
    setApplied(draft);
  };
  const reset = () => {
    setDraft(EMPTY_FILTERS);
    setApplied(EMPTY_FILTERS);
    setPage(1);
  };

  const totalPages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;

  return (
    <AppShell>
      <div className="space-y-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-blue-600">Security</div>
          <h1 className="mt-1 text-xl font-bold text-slate-900">Audit log</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">
            Every read and write of patient data, denied request and sign-in attempt. Entries hold ids and routes
            only, never patient details.
          </p>
        </div>

        <form onSubmit={apply} className="grid grid-cols-2 gap-3 rounded-2xl border border-slate-200 bg-white p-4 md:grid-cols-5">
          <Field label="Action">
            <select className={fieldClass} value={draft.action} onChange={set("action")}>
              <option value="">Any</option>
              {AUDIT_ACTIONS.map((a) => (
                <option key={a} value={a}>{a.replace("_", " ")}</option>
              ))}
            </select>
          </Field>
          <Field label="Patient id">
            <input className={fieldClass} inputMode="numeric" value={draft.patientId} onChange={set("patientId")} />
          </Field>
          <Field label="User id">
            <input className={fieldClass} inputMode="numeric" value={draft.userId} onChange={set("userId")} />
          </Field>
          <Field label="From">
            <input className={fieldClass} type="date" value={draft.from} onChange={set("from")} />
          </Field>
          <Field label="To">
            <input className={fieldClass} type="date" value={draft.to} onChange={set("to")} />
          </Field>
          <div className="col-span-2 flex gap-2 md:col-span-5">
            <Button type="submit" disabled={isLoading}>Apply filters</Button>
            <Button variant="secondary" onClick={reset} disabled={isLoading}>Reset</Button>
            <Button variant="secondary" onClick={reload} disabled={isLoading}>Refresh</Button>
          </div>
        </form>

        {error ? (
          <Alert tone="error" title="Could not load the audit log">{error.message || "Request failed"}</Alert>
        ) : null}

        {data ? <AuditLogTable logs={data.logs} /> : <div className="text-sm text-slate-500">{isLoading ? "Loading..." : ""}</div>}

        {data ? (
          <div className="flex items-center justify-between text-sm text-slate-600">
            <span>{data.total} entries</span>
            <div className="flex items-center gap-2">
              <Button variant="secondary" disabled={page <= 1 || isLoading} onClick={() => setPage((p) => p - 1)}>Previous</Button>
              <span>Page {page} of {totalPages}</span>
              <Button variant="secondary" disabled={page >= totalPages || isLoading} onClick={() => setPage((p) => p + 1)}>Next</Button>
            </div>
          </div>
        ) : null}
      </div>
    </AppShell>
  );
}
