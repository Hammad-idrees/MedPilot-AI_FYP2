import { AppShell } from "../../../layouts/AppShell";
import { CreateUserCard } from "../../../features/adminUsers/components/CreateUserCard";

export function AdminCreateUserPage() {
  return (
    <AppShell>
      <div className="space-y-6">
        {/* Page header */}
        <div className="relative overflow-hidden rounded-2xl border border-blue-100 bg-linear-to-br from-white via-blue-50/55 to-sky-50/65 p-6 shadow-sm">
          <div
            className="pointer-events-none absolute -right-10 -top-10 h-44 w-44 rounded-full bg-blue-300/20 blur-3xl"
            aria-hidden="true"
          />
          <div className="relative">
            <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-blue-600">
              User management
            </div>
            <h1 className="mt-1 text-xl font-bold text-slate-900">Create users</h1>
            <p className="mt-1 max-w-xl text-sm text-slate-500">
              Provision doctor, receptionist, nurse, lab administrator, researcher and student accounts. Fill in the required
              information and submit — credentials are sent immediately.
            </p>
          </div>
        </div>

        {/* One card per account type */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <CreateUserCard role="DOCTOR" />
          <CreateUserCard role="RECEPTIONIST" />
          <CreateUserCard role="NURSE" />
          <CreateUserCard role="LAB_ADMIN" />
          <CreateUserCard role="RESEARCHER" />
          <CreateUserCard role="STUDENT" />
        </div>
      </div>
    </AppShell>
  );
}
