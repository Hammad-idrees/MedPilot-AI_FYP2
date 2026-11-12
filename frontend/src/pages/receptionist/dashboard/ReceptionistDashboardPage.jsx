import { useNavigate } from "react-router-dom";
import { Alert } from "../../../components/ui/Alert";
import { useAuth } from "../../../features/auth/context/AuthContext";
import { useReceptionistStats } from "../../../features/receptionistDashboard/hooks/useReceptionistStats";
import { usePatients } from "../../../features/patients/hooks/usePatients";
import { ReceptionistHeroCarousel } from "./components/ReceptionistHeroCarousel";
import { ReceptionistQuickActionCard } from "./components/ReceptionistQuickActionCard";
import { ReceptionistStatCard } from "./components/ReceptionistStatCard";
import { ReceptionistTopNavbar } from "./components/ReceptionistTopNavbar";
import { DailyRegistrationsBar } from "./components/DailyRegistrationsBar";
import { AssignmentStatusDonut } from "./components/AssignmentStatusDonut";
import { DoctorWorkloadBar } from "./components/DoctorWorkloadBar";
import { PatientAssignmentRegistry } from "./components/PatientAssignmentRegistry";

export function ReceptionistDashboardPage() {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { stats, isLoading, error, refresh } = useReceptionistStats();
  const { patients, isLoading: patientsLoading } = usePatients();

  return (
    <div className="min-h-screen bg-(--bg)">
      <ReceptionistTopNavbar user={user} onLogout={logout} />

      <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6 md:px-8 md:py-8">
        <h1 className="sr-only">Receptionist dashboard</h1>
        <ReceptionistHeroCarousel onRefresh={refresh} isRefreshing={isLoading} />

        {error ? (
          <Alert tone="error" title="Could not load stats">
            {error.message || "Request failed"}
          </Alert>
        ) : null}

        <div>
          <h2 className="mb-3 text-sm font-semibold text-(--text)">Overview</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <ReceptionistStatCard
              label="Total patients"
              value={stats?.totalPatients}
              variant="patients"
            />
            <ReceptionistStatCard
              label="Total doctors"
              value={stats?.totalDoctors}
              variant="doctors"
            />
          </div>
        </div>

        <div>
          <h2 className="mb-1 text-sm font-semibold text-(--text)">
            Patient tasks
          </h2>
          <p className="mb-4 text-xs text-(--muted)">
            Jump to registration, assignment, record removal, or report digitalization.
          </p>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            <ReceptionistQuickActionCard
              action="add"
              title="Add patient"
              description="Register a new patient record."
              variant="primary"
              onClick={() => navigate("/receptionist/patients/create")}
            />
            <ReceptionistQuickActionCard
              action="assign"
              title="Assign to doctor"
              description="Link a patient to a doctor."
              variant="secondary"
              onClick={() => navigate("/receptionist/patients/assign")}
            />
            <ReceptionistQuickActionCard
              action="delete"
              title="Delete patient"
              description="Remove a patient from the system."
              variant="secondary"
              onClick={() => navigate("/receptionist/patients/delete")}
            />
            <ReceptionistQuickActionCard
              action="ocr"
              title="Report OCR"
              description="Digitalize scanned lab reports with OCR."
              variant="secondary"
              onClick={() => navigate("/receptionist/ocr")}
            />
          </div>
        </div>

        <div>
          <h2 className="mb-1 text-sm font-semibold text-(--text)">Assignment Registry</h2>
          <p className="mb-4 text-xs text-(--muted)">
            Full view of patient–doctor assignments and who registered each patient.
          </p>
          <PatientAssignmentRegistry
            patients={patients}
            isLoading={patientsLoading}
          />
        </div>

        <div>
          <h2 className="mb-1 text-sm font-semibold text-(--text)">Analytics</h2>
          <p className="mb-4 text-xs text-(--muted)">
            Live charts derived from your patient registry.
          </p>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="lg:col-span-2">
              <DailyRegistrationsBar
                patients={patients}
                isLoading={patientsLoading}
              />
            </div>
            <AssignmentStatusDonut
              patients={patients}
              isLoading={patientsLoading}
            />
          </div>
          <div className="mt-4">
            <DoctorWorkloadBar
              patients={patients}
              isLoading={patientsLoading}
            />
          </div>
        </div>

      </main>
    </div>
  );
}
