import { useMemo, useState } from "react";
import { Alert } from "../../../components/ui/Alert";
import { Button } from "../../../components/ui/Button";
import { Input } from "../../../components/ui/Input";
import { Select } from "../../../components/ui/Select";
import { useAuth } from "../../../features/auth/context/AuthContext";
import { usePatients } from "../../../features/patients/hooks/usePatients";
import { ReceptionistTopNavbar } from "../dashboard/components/ReceptionistTopNavbar";
import { useDeletePatient } from "../../../features/patients/hooks/useDeletePatient";

export function ReceptionistDeletePatientPage() {
  const { user, logout } = useAuth();
  const { patients, byId, isLoading, error, refresh } = usePatients();
  const {
    remove,
    isLoading: deleting,
    error: deleteError,
    success,
    clearStatus,
  } = useDeletePatient();

  const [search, setSearch] = useState("");
  const [patientId, setPatientId] = useState("");
  const [confirmText, setConfirmText] = useState("");

  const filteredPatients = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return patients;
    return patients.filter((p) => {
      const name = (p.fullName || "").toLowerCase();
      const cnic = (p.cnic || "").toLowerCase();
      return name.includes(q) || cnic.includes(q);
    });
  }, [patients, search]);

  const patientOptions = filteredPatients.slice(0, 200).map((p) => ({
    value: String(p.id),
    label: `${p.fullName} • ${p.cnic} • ID ${p.id}`,
  }));

  const selectedPatient = byId.get(String(patientId)) || null;

  const canDelete =
    Boolean(patientId) &&
    confirmText.trim().toUpperCase() === "DELETE" &&
    !deleting;

  const onDelete = async () => {
    if (!patientId) return;
    await remove(Number(patientId));
    setPatientId("");
    setConfirmText("");
    await refresh();
  };

  return (
    <div className="min-h-screen bg-(--bg)">
      <ReceptionistTopNavbar user={user} onLogout={logout} />
      <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6 md:px-8 md:py-8">
        <div className="rounded-2xl border border-blue-100 bg-linear-to-br from-[#EFF6FF] via-white to-[#DBEAFE] p-6 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="text-lg font-semibold text-(--text)">
                Delete patient
              </div>
              <div className="mt-2 text-sm text-(--muted)">
                Delete a patient record from the system. This will remove the
                patient even if they are assigned to a doctor.
              </div>
            </div>
            <div className="flex gap-3">
              <Button variant="secondary" onClick={clearStatus} disabled={deleting}>
                Clear status
              </Button>
              <Button variant="secondary" onClick={refresh} disabled={isLoading}>
                {isLoading ? "Loading..." : "Refresh list"}
              </Button>
            </div>
          </div>
        </div>

        {error ? (
          <Alert tone="error" title="Could not load patients">
            {error.message || "Request failed"}
          </Alert>
        ) : null}

        {success ? (
          <Alert tone="success" title="Deleted">
            {success.message || "Patient deleted successfully"}
          </Alert>
        ) : null}

        {deleteError ? (
          <Alert tone="error" title="Delete failed">
            {deleteError.message || "Request failed"}
          </Alert>
        ) : null}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-2xl border border-(--border) bg-(--card) p-6 shadow-sm space-y-4">
            <div className="text-sm font-semibold text-(--text)">
              Select patient
            </div>

            <Input
              label="Search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name or CNIC..."
            />

            <Select
              label="Patient"
              value={patientId}
              onChange={(e) => {
                setPatientId(e.target.value);
                setConfirmText("");
              }}
              options={patientOptions}
              placeholder={
                patientOptions.length ? "Select a patient" : "No patients found"
              }
            />

            {selectedPatient ? (
              <div className="rounded-lg border border-(--border) bg-(--bg) p-3 text-sm text-(--text)">
                <div className="font-medium">{selectedPatient.fullName}</div>
                <div className="text-(--muted)">
                  CNIC: {selectedPatient.cnic} • Blood group:{" "}
                  {selectedPatient.bloodGroup}
                </div>
                <div className="text-(--muted)">
                  Assigned doctor ID:{" "}
                  {selectedPatient.assignedDoctorId ?? "Not assigned"}
                </div>
              </div>
            ) : (
              <div className="text-sm text-(--muted)">
                Pick a patient to delete.
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-(--border) bg-(--card) p-6 shadow-sm space-y-4">
            <div className="text-sm font-semibold text-(--text)">
              Confirm delete
            </div>

            <Alert tone="warning" title="Important">
              This action cannot be undone. Type <span className="font-semibold">DELETE</span>{" "}
              to confirm.
            </Alert>

            <Input
              label='Type "DELETE" to confirm'
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder="DELETE"
              required
            />

            <Button
              variant="danger"
              className="w-full"
              disabled={!canDelete}
              onClick={onDelete}
            >
              {deleting ? "Deleting..." : "Delete patient"}
            </Button>
          </div>
        </div>
      </main>
    </div>
  );
}

