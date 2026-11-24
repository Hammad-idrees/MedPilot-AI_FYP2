import { AppShell } from "../../../layouts/AppShell";
import { ClinicOverview } from "../../../features/predictive/components/ClinicOverview";

export function AdminClinicOverviewPage() {
  return (
    <AppShell>
      <div className="space-y-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-blue-600">Predictive analytics</div>
          <h1 className="mt-1 text-xl font-bold text-slate-900">Clinic overview</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-500">
            Risk categories, diabetes and blood pressure control, testing coverage, open care gaps and the state of the models across the whole clinic. Aggregates only: small groups
            are hidden and no patient is identified.
          </p>
        </div>
        <ClinicOverview />
      </div>
    </AppShell>
  );
}
