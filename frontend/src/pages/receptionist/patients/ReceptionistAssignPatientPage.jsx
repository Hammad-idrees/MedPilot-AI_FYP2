import { useState } from "react";
import { useLocation } from "react-router-dom";
import { Alert } from "../../../components/ui/Alert";
import { Button } from "../../../components/ui/Button";
import { Input } from "../../../components/ui/Input";
import { Select } from "../../../components/ui/Select";
import { useAuth } from "../../../features/auth/context/AuthContext";
import { useAssignPatient } from "../../../features/patients/hooks/useAssignPatient";
import { useUnassignPatient } from "../../../features/patients/hooks/useUnassignPatient";
import { ReceptionistTopNavbar } from "../dashboard/components/ReceptionistTopNavbar";
import { useDoctors } from "../../../features/users/hooks/useDoctors";
import { usePatients } from "../../../features/patients/hooks/usePatients";

/* ── Small info card ─────────────────────────────────────────────────────── */
function InfoCard({ label, value }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</span>
      <span className="text-sm font-semibold text-slate-800">{value || "—"}</span>
    </div>
  );
}

/* ── Current assignment badge ────────────────────────────────────────────── */
function CurrentAssignmentPanel({ patient, doctorsById, onRemove, isRemoving }) {
  const currentDoctor = patient?.assignedDoctorId
    ? doctorsById.get(String(patient.assignedDoctorId))
    : null;
  const isAssigned = !!patient?.assignedDoctorId;

  if (!patient) return null;

  return (
    <div className={`rounded-2xl border p-4 ${
      isAssigned
        ? "border-amber-200 bg-amber-50"
        : "border-emerald-200 bg-emerald-50"
    }`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
            isAssigned ? "bg-amber-100" : "bg-emerald-100"
          }`}>
            <svg className={`h-4 w-4 ${isAssigned ? "text-amber-600" : "text-emerald-600"}`}
              fill="none" stroke="currentColor" viewBox="0 0 24 24">
              {isAssigned ? (
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                  d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
              ) : (
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                  d="M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z" />
              )}
            </svg>
          </div>
          <div>
            <p className={`text-xs font-bold uppercase tracking-wider ${
              isAssigned ? "text-amber-600" : "text-emerald-600"
            }`}>
              {isAssigned ? "Currently assigned" : "Not yet assigned"}
            </p>
            {isAssigned && currentDoctor ? (
              <>
                <p className="text-sm font-extrabold text-slate-900">{currentDoctor.fullName}</p>
                <p className="text-xs text-slate-500">
                  {currentDoctor.doctorProfile?.specialization || "Doctor"} · {currentDoctor.hospital}
                </p>
              </>
            ) : isAssigned ? (
              <p className="text-sm font-semibold text-slate-700">Doctor ID #{patient.assignedDoctorId}</p>
            ) : (
              <p className="text-sm font-semibold text-slate-700">{patient.fullName} has no doctor yet</p>
            )}
          </div>
        </div>

        {/* Remove assignment button */}
        {isAssigned && (
          <button
            type="button"
            onClick={onRemove}
            disabled={isRemoving}
            className="flex items-center gap-1.5 rounded-xl border border-red-200 bg-white px-3 py-2 text-xs font-bold text-red-600 shadow-sm transition hover:bg-red-50 disabled:opacity-50"
          >
            <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M13 7a4 4 0 11-8 0 4 4 0 018 0zM9 14a6 6 0 00-6 6v1h12v-1a6 6 0 00-6-6zM21 12h-6" />
            </svg>
            {isRemoving ? "Removing…" : "Remove assignment"}
          </button>
        )}
      </div>

      {/* Reassign notice */}
      {isAssigned && (
        <p className="mt-3 rounded-lg border border-amber-200 bg-white/70 px-3 py-2 text-[11px] text-amber-700">
          <span className="font-bold">Reassigning:</span> Selecting a new doctor below will
          replace the current assignment. The current doctor will lose access to this patient.
        </p>
      )}
    </div>
  );
}

export function ReceptionistAssignPatientPage() {
  const { user, logout } = useAuth();
  const location = useLocation();

  const { submit: assign, isLoading: assigning, error: assignError,
          fieldErrors, success: assignSuccess, clearStatus: clearAssign } = useAssignPatient();

  const { submit: unassign, isLoading: unassigning, error: unassignError,
          success: unassignSuccess, clearStatus: clearUnassign } = useUnassignPatient();

  const { patients, byId: patientsById, isLoading: patientsLoading,
          error: patientsError, refresh: refreshPatients } = usePatients();

  const { doctors, byId: doctorsById, isLoading: doctorsLoading,
          error: doctorsError } = useDoctors();

  const [patientId,    setPatientId]    = useState(() =>
    location?.state?.patientId ? String(location.state.patientId) : "");
  const [patientSearch, setPatientSearch] = useState("");
  const [doctorId,     setDoctorId]     = useState("");
  const [confirmUnassign, setConfirmUnassign] = useState(false);

  /* ── derived ─────────────────────────────────────────────────────────────── */
  const selectedPatient = patientsById.get(String(patientId));
  const selectedDoctor  = doctorsById.get(String(doctorId));
  const isCurrentlyAssigned = !!selectedPatient?.assignedDoctorId;

  const patientOptions = patients
    .filter((p) => {
      if (!patientSearch?.trim()) return true;
      const q = patientSearch.trim().toLowerCase();
      return (
        p.fullName?.toLowerCase().includes(q) ||
        p.cnic?.toLowerCase().includes(q)
      );
    })
    .slice(0, 50)
    .map((p) => ({
      value: String(p.id),
      label: `${p.fullName} • ${p.cnic}${p.assignedDoctorId ? " • ✓ assigned" : ""}`,
    }));

  const doctorOptions = doctors.slice(0, 200).map((d) => ({
    value: String(d.id),
    label: `${d.fullName} • ${d.doctorProfile?.specialization || "Doctor"} • ${d.hospital}`,
  }));

  /* ── handlers ────────────────────────────────────────────────────────────── */
  const handleAssign = async (e) => {
    e.preventDefault();
    await assign({ patientId: Number(patientId), doctorId: Number(doctorId) });
    await refreshPatients();
    setDoctorId("");
  };

  const handleUnassign = async () => {
    if (!confirmUnassign) { setConfirmUnassign(true); return; }
    setConfirmUnassign(false);
    await unassign(Number(patientId));
    await refreshPatients();
  };

  const handlePatientChange = (val) => {
    setPatientId(val);
    setDoctorId("");
    setConfirmUnassign(false);
    clearAssign();
    clearUnassign();
  };

  const canAssign = patientId && doctorId && !assigning && !unassigning;

  /* ── success messages ────────────────────────────────────────────────────── */
  const successPatient = patientsById.get(String(assignSuccess?.patient?.id || patientId));
  const successNewDoctor = doctorsById.get(String(assignSuccess?.patient?.assignedDoctorId));

  return (
    <div className="min-h-screen bg-(--bg)">
      <ReceptionistTopNavbar user={user} onLogout={logout} />

      <main className="mx-auto w-full max-w-4xl space-y-6 px-4 py-6 md:px-8 md:py-8">

        {/* Page header */}
        <div className="rounded-2xl border border-blue-100 bg-linear-to-br from-[#EFF6FF] via-white to-[#DBEAFE] p-6 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-indigo-600 to-blue-500 shadow-sm shadow-indigo-200">
              <svg className="h-5 w-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                  d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
              </svg>
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-widest text-blue-600">Patient Management</p>
              <h1 className="text-lg font-extrabold text-slate-900">Assign / Reassign Patient</h1>
              <p className="text-xs text-slate-500">Link a patient to a doctor, change their doctor, or remove the assignment</p>
            </div>
          </div>
        </div>

        {/* Global errors */}
        {(patientsError || doctorsError) && (
          <div className="space-y-2">
            {patientsError && <Alert tone="warning" title="Patient list unavailable">{patientsError.message}</Alert>}
            {doctorsError  && <Alert tone="warning" title="Doctor list unavailable">{doctorsError.message}</Alert>}
          </div>
        )}

        {/* Assign success */}
        {assignSuccess && (
          <Alert tone="success" title="Assignment saved">
            <span className="font-semibold">{successPatient?.fullName || "Patient"}</span> is now
            assigned to <span className="font-semibold">{successNewDoctor?.fullName || "the selected doctor"}</span>.
          </Alert>
        )}

        {/* Unassign success */}
        {unassignSuccess && (
          <Alert tone="success" title="Assignment removed">
            The patient has been unassigned. You can now assign them to a new doctor below.
          </Alert>
        )}

        {/* Assign / unassign errors */}
        {assignError && <Alert tone="error" title="Assignment failed">{assignError.message || "Request failed"}</Alert>}
        {unassignError && <Alert tone="error" title="Could not remove assignment">{unassignError.message || "Request failed"}</Alert>}

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">

          {/* ── Step 1: pick patient ── */}
          <div>
            <p className="mb-3 text-xs font-bold uppercase tracking-widest text-slate-500">Step 1 — Select patient</p>
            <div className="space-y-3">
              <Input
                label="Search patient"
                value={patientSearch}
                onChange={(e) => setPatientSearch(e.target.value)}
                placeholder="Filter by name or CNIC…"
              />
              <Select
                label={`Patient${patientsLoading ? " (loading…)" : ""}`}
                value={patientId}
                onChange={(e) => handlePatientChange(e.target.value)}
                options={patientOptions}
                required
                error={fieldErrors.id}
                placeholder={
                  patientsLoading ? "Loading patients…"
                  : patientOptions.length ? "Select a patient"
                  : "No patients found"
                }
              />
            </div>

            {/* Patient details */}
            {selectedPatient && (
              <div className="mt-3 grid grid-cols-2 gap-3 rounded-xl border border-slate-100 bg-slate-50 p-4 sm:grid-cols-4">
                <InfoCard label="Full name"   value={selectedPatient.fullName} />
                <InfoCard label="CNIC"        value={selectedPatient.cnic} />
                <InfoCard label="Blood group" value={selectedPatient.bloodGroup} />
                <InfoCard label="Gender"      value={selectedPatient.gender} />
              </div>
            )}
          </div>

          {/* ── Current assignment panel ── */}
          {selectedPatient && (
            <>
              <div className="h-px bg-slate-100" />
              <div>
                <p className="mb-3 text-xs font-bold uppercase tracking-widest text-slate-500">Current assignment</p>
                <CurrentAssignmentPanel
                  patient={selectedPatient}
                  doctorsById={doctorsById}
                  onRemove={handleUnassign}
                  isRemoving={unassigning}
                />
                {/* Confirm unassign prompt */}
                {confirmUnassign && (
                  <div className="mt-2 flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3">
                    <p className="flex-1 text-sm font-semibold text-red-700">
                      Are you sure you want to remove this assignment?
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={handleUnassign}
                        disabled={unassigning}
                        className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"
                      >
                        {unassigning ? "Removing…" : "Yes, remove"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmUnassign(false)}
                        className="rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-bold text-red-600 hover:bg-red-50"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          {/* ── Step 2: pick new doctor ── */}
          {selectedPatient && (
            <>
              <div className="h-px bg-slate-100" />
              <div>
                <p className="mb-3 text-xs font-bold uppercase tracking-widest text-slate-500">
                  Step 2 — {isCurrentlyAssigned ? "Reassign to new doctor" : "Assign to doctor"}
                </p>
                <form className="space-y-3" onSubmit={handleAssign}>
                  <Select
                    label={`Doctor${doctorsLoading ? " (loading…)" : ""}`}
                    value={doctorId}
                    onChange={(e) => setDoctorId(e.target.value)}
                    options={doctorOptions}
                    required
                    error={fieldErrors.doctorId}
                    placeholder={
                      doctorsLoading ? "Loading doctors…"
                      : doctorOptions.length ? "Select a doctor"
                      : "No doctors found"
                    }
                  />

                  {selectedDoctor && (
                    <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-100 bg-slate-50 p-4 sm:grid-cols-3">
                      <InfoCard label="Name"           value={selectedDoctor.fullName} />
                      <InfoCard label="Specialization" value={selectedDoctor.doctorProfile?.specialization} />
                      <InfoCard label="Hospital"       value={selectedDoctor.hospital} />
                    </div>
                  )}

                  <Button type="submit" className="w-full" disabled={!canAssign}>
                    {assigning
                      ? "Saving…"
                      : isCurrentlyAssigned
                      ? "Reassign to this doctor"
                      : "Assign to this doctor"}
                  </Button>
                </form>
              </div>
            </>
          )}

        </div>
      </main>
    </div>
  );
}
