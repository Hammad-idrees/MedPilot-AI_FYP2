import { AppShell } from "../../layouts/AppShell";
import { Alert } from "../../components/ui/Alert";
import { AdminOverviewCard } from "../../features/adminDashboard/components/AdminOverviewCard";
import { AdminStatCard } from "../../features/adminDashboard/components/AdminStatCard";
import { AdminActivityCharts } from "../../features/adminDashboard/components/AdminActivityCharts";
import { AdminEntityList } from "../../features/adminDashboard/components/AdminEntityList";
import { PatientRegistrationsChart } from "../../features/adminDashboard/components/PatientRegistrationsChart";
import { useAdminStats } from "../../features/adminDashboard/hooks/useAdminStats";

export function SystemAdminDashboard() {
  const { stats, isLoading, error, refresh } = useAdminStats();

  return (
    <AppShell>
      <div className="space-y-6">
        <AdminOverviewCard isLoading={isLoading} onRefresh={refresh} />

        {error ? (
          <Alert tone="error" title="Could not load stats">
            {error.message || "Request failed"}
          </Alert>
        ) : null}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <AdminStatCard
            label="Total patients"
            value={stats?.totalPatients}
            accent="blue"
            helper="Registered in MedPilot AI"
          />
          <AdminStatCard
            label="Total doctors"
            value={stats?.totalDoctors}
            accent="indigo"
            helper="Active doctor accounts"
          />
          <AdminStatCard
            label="Total receptionists"
            value={stats?.totalReceptionists}
            accent="cyan"
            helper="Front-desk and intake staff"
          />
        </div>

        <AdminEntityList />

        <PatientRegistrationsChart />

        <AdminActivityCharts stats={stats} />
      </div>
    </AppShell>
  );
}

