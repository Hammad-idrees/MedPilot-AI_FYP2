import { useMyAssignedPatients } from "../../../features/patients/hooks/useMyAssignedPatients";
import { Alert } from "../../../components/ui/Alert";
import { useAuth } from "../../../features/auth/context/AuthContext";
import { DoctorTopNavbar } from "./components/DoctorTopNavbar";
import { DoctorQuickActionCard } from "./components/DoctorQuickActionCard";
import { DoctorHeroSection } from "./components/DoctorHeroSection";
import { DoctorInsightCard } from "./components/DoctorInsightCard";
import { DoctorGreetingBar } from "./components/DoctorGreetingBar";
import { DoctorKpiStrip } from "./components/DoctorKpiStrip";
import { DoctorPatientsTable } from "./components/DoctorPatientsTable";
import { DoctorAiStatusBadge } from "./components/DoctorAiStatusBadge";
import { DoctorPatientInsightsChart } from "./components/DoctorPatientInsightsChart";
import { DoctorMorningRoundCard } from "./components/DoctorMorningRoundCard";

export function DoctorDashboardPage() {
  const { user, logout } = useAuth();
  const { patients, isLoading, error, refresh } = useMyAssignedPatients();

  return (
    <div className="min-h-screen bg-(--bg)">
      <DoctorTopNavbar user={user} onLogout={logout} />

      <main className="mx-auto w-full max-w-[1600px] space-y-4 px-4 py-4 sm:space-y-5 sm:px-6 sm:py-5 md:px-10">

        {/* Greeting bar — time, date, live clock, rotating clinical tip */}
        <DoctorGreetingBar userName={user?.fullName} />

        {/* Hero */}
        <DoctorHeroSection
          assignedCount={patients.length}
          isLoading={isLoading}
          onRefresh={refresh}
        />

        {error ? (
          <Alert tone="error" title="Could not load dashboard data">
            {error.message || "Request failed"}
          </Alert>
        ) : null}

        {/* Who needs the doctor first, by voice or button */}
        <DoctorMorningRoundCard />

        {/* KPI strip — computed from patients data */}
        <DoctorKpiStrip patients={patients} />

        {/* Patient demographic insights */}
        <DoctorPatientInsightsChart patients={patients} isLoading={isLoading} />

        {/* Quick-action cards */}
        <section className="grid grid-cols-1 gap-4 md:grid-cols-2 md:items-stretch xl:grid-cols-3">
          <DoctorQuickActionCard
            elevateOnHover
            icon="patients"
            title="Assigned patients"
            description="Open your live patient list and inspect details in one place."
            to="/doctor/patients/assigned"
            meta={`${patients.length} currently assigned`}
          />
          <DoctorQuickActionCard
            elevateOnHover
            icon="medSafety"
            title="Medication safety"
            description="Check drug interactions, allergy conflicts and safe dose ranges before prescribing."
            to="/doctor/medication-safety"
            meta="Safety checker"
          />
          <DoctorQuickActionCard
            elevateOnHover
            icon="xray"
            title="X-ray Analysis"
            description="AI-assisted chest X-ray analysis with detected abnormality overlay."
            to="/doctor/xray-analysis"
            meta="Vision AI module"
          />
        </section>
        <section className="grid grid-cols-1 gap-4 md:grid-cols-2 md:items-stretch xl:grid-cols-2">
          <DoctorQuickActionCard
            elevateOnHover
            icon="predictive"
            title="Predictive Analytics"
            description="ML-powered chronic disease risk stratification — identify High/Medium/Low risk patients proactively."
            to="/doctor/predictive-analytics"
            meta="Module 4 — Risk AI"
          />
          <DoctorInsightCard />
        </section>

        {/* Patients at-a-glance table */}
        <DoctorPatientsTable patients={patients} isLoading={isLoading} />

        {/* Bottom status row */}
        <div className="flex flex-col gap-3 rounded-2xl border border-slate-100 bg-white px-4 py-3 shadow-sm sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-5">
          <div className="flex items-center gap-2">
            <svg className="h-4 w-4 text-slate-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <span className="text-xs text-slate-500">
              MedPilot AI · Clinical Decision Support Platform
            </span>
          </div>
          <DoctorAiStatusBadge />
        </div>

      </main>
    </div>
  );
}
