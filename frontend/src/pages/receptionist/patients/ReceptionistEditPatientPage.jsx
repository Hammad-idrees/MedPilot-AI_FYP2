import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Alert } from "../../../components/ui/Alert";
import { Button } from "../../../components/ui/Button";
import { Input } from "../../../components/ui/Input";
import { Select } from "../../../components/ui/Select";
import { useAuth } from "../../../features/auth/context/AuthContext";
import { useUpdatePatient } from "../../../features/patients/hooks/useUpdatePatient";
import { ReceptionistTopNavbar } from "../dashboard/components/ReceptionistTopNavbar";
import { MedicationsTagInput } from "./components/MedicationsTagInput";

const genderOptions = [
  { value: "MALE",   label: "Male"   },
  { value: "FEMALE", label: "Female" },
  { value: "OTHER",  label: "Other"  },
];

const bloodGroupOptions = ["A+","A-","B+","B-","AB+","AB-","O+","O-"].map(
  (g) => ({ value: g, label: g }),
);

/* Parse the stored comma-separated medications string back into an array */
function parseMedications(raw) {
  if (!raw) return [];
  return raw.split(",").map((s) => s.trim()).filter(Boolean);
}

function toDateInput(iso) {
  if (!iso) return "";
  return iso.slice(0, 10);
}

export function ReceptionistEditPatientPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const patientId = searchParams.get("id");

  const { load, submit, isFetching, isLoading, error, fieldErrors, success, clearStatus } =
    useUpdatePatient();

  // ── form state ────────────────────────────────────────────────────────────
  const [fullName,         setFullName]         = useState("");
  const [dateOfBirth,      setDateOfBirth]      = useState("");
  const [gender,           setGender]           = useState("");
  const [phoneNumber,      setPhoneNumber]      = useState("");
  const [cnic,             setCnic]             = useState("");
  const [bloodGroup,       setBloodGroup]       = useState("");
  const [weight,           setWeight]           = useState("");
  const [heightCm,         setHeightCm]         = useState("");
  const [allergies,        setAllergies]        = useState("");
  const [chronicDiseases,  setChronicDiseases]  = useState("");
  const [medications,      setMedications]      = useState([]);
  const [loadError,        setLoadError]        = useState(null);

  // ── load patient on mount ─────────────────────────────────────────────────
  useEffect(() => {
    if (!patientId) return;
    load(patientId).then((p) => {
      if (!p) { setLoadError("Patient not found."); return; }
      setFullName(p.fullName ?? "");
      setDateOfBirth(toDateInput(p.dateOfBirth));
      setGender(p.gender ?? "");
      setPhoneNumber(p.phoneNumber ?? "");
      setCnic(p.cnic ?? "");
      setBloodGroup(p.bloodGroup ?? "");
      setWeight(p.weight != null ? String(p.weight) : "");
      setHeightCm(p.heightCm != null ? String(p.heightCm) : "");
      setAllergies(p.allergies ?? "");
      setChronicDiseases(p.chronicDiseases ?? "");
      setMedications(parseMedications(p.currentMedications));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patientId]);

  const payload = useMemo(() => ({
    fullName,
    dateOfBirth,
    gender,
    phoneNumber,
    cnic,
    bloodGroup,
    weight: weight.trim() ? Number(weight) : undefined,
    heightCm: heightCm.trim() ? Number(heightCm) : undefined,
    allergies: allergies.trim() ? allergies : undefined,
    chronicDiseases: chronicDiseases.trim() ? chronicDiseases : undefined,
    currentMedications: medications.length > 0 ? medications : undefined,
  }), [fullName, dateOfBirth, gender, phoneNumber, cnic, bloodGroup, weight, heightCm, allergies, chronicDiseases, medications]);

  const canSubmit = fullName && dateOfBirth && gender && phoneNumber && cnic && bloodGroup && !isLoading && !isFetching;

  const onSubmit = async (e) => {
    e.preventDefault();
    await submit(patientId, payload);
  };

  // ── guard ─────────────────────────────────────────────────────────────────
  if (!patientId) {
    return (
      <div className="min-h-screen bg-(--bg)">
        <ReceptionistTopNavbar user={user} onLogout={logout} />
        <main className="mx-auto w-full max-w-6xl px-4 py-10 md:px-8">
          <Alert tone="error" title="No patient selected">
            Open this page from the patient list — no patient ID was provided in the URL.
          </Alert>
          <div className="mt-4">
            <Button onClick={() => navigate("/receptionist/patients/edit/search")}>
              Search patients
            </Button>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-(--bg)">
      <ReceptionistTopNavbar user={user} onLogout={logout} />

      <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6 md:px-8 md:py-8">
        {/* Page header */}
        <div className="rounded-2xl border border-blue-100 bg-linear-to-br from-[#EFF6FF] via-white to-[#DBEAFE] p-6 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-indigo-600 to-blue-500 shadow-sm shadow-indigo-200">
                <svg className="h-5 w-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                </svg>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-widest text-blue-600">Patient Record</p>
                <h1 className="text-lg font-extrabold text-slate-900">Edit Patient Details</h1>
                {patientId && (
                  <p className="text-xs text-slate-500">ID #{patientId}</p>
                )}
              </div>
            </div>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => navigate(-1)} disabled={isLoading}>
                ← Back
              </Button>
              <Button variant="secondary" onClick={clearStatus} disabled={isLoading}>
                Clear status
              </Button>
            </div>
          </div>
        </div>

        {/* Load error */}
        {loadError && (
          <Alert tone="error" title="Could not load patient">
            {loadError}
          </Alert>
        )}

        {/* Success */}
        {success && (
          <Alert tone="success" title="Patient updated">
            <div className="text-sm">
              <p>Changes saved for <span className="font-semibold">{success?.patient?.fullName}</span>.</p>
              <div className="mt-3">
                <Button variant="secondary" onClick={() => navigate(-1)}>← Back</Button>
              </div>
            </div>
          </Alert>
        )}

        {/* API error */}
        {error && !success && (
          <Alert tone="error" title="Update failed">
            {error.message || "Request failed"}
          </Alert>
        )}

        {/* Loading skeleton */}
        {isFetching ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className={`space-y-1.5 ${i >= 6 ? "md:col-span-2" : ""}`}>
                  <div className="h-4 w-24 animate-pulse rounded bg-slate-100" />
                  <div className="h-10 w-full animate-pulse rounded-xl bg-slate-100" />
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <form className="space-y-4" onSubmit={onSubmit}>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">

                <Input
                  label="Full name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                  error={fieldErrors.fullName}
                />

                <Input
                  label="Date of birth"
                  type="date"
                  value={dateOfBirth}
                  onChange={(e) => setDateOfBirth(e.target.value)}
                  required
                  error={fieldErrors.dateOfBirth}
                />

                <Select
                  label="Gender"
                  value={gender}
                  onChange={(e) => setGender(e.target.value)}
                  options={genderOptions}
                  required
                  error={fieldErrors.gender}
                  placeholder="Select gender"
                />

                <Input
                  label="Phone number"
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  required
                  error={fieldErrors.phoneNumber}
                />

                <Input
                  label="CNIC"
                  value={cnic}
                  onChange={(e) => setCnic(e.target.value)}
                  required
                  error={fieldErrors.cnic}
                  placeholder="e.g. 12345-1234567-1"
                />

                <Select
                  label="Blood group"
                  value={bloodGroup}
                  onChange={(e) => setBloodGroup(e.target.value)}
                  options={bloodGroupOptions}
                  required
                  error={fieldErrors.bloodGroup}
                  placeholder="Select blood group"
                />

                <Input
                  label="Weight (kg, optional)"
                  type="number"
                  min="0.1"
                  max="700"
                  step="0.1"
                  value={weight}
                  onChange={(e) => setWeight(e.target.value)}
                  error={fieldErrors.weight}
                  placeholder="e.g. 70.5"
                />

                <Input
                  label="Height (cm, optional)"
                  type="number"
                  min="50"
                  max="260"
                  step="0.1"
                  value={heightCm}
                  onChange={(e) => setHeightCm(e.target.value)}
                  error={fieldErrors.heightCm}
                  placeholder="e.g. 172"
                />

                <div className="md:col-span-2">
                  <Input
                    label="Allergies (optional)"
                    value={allergies}
                    onChange={(e) => setAllergies(e.target.value)}
                    error={fieldErrors.allergies}
                    placeholder="e.g. Penicillin"
                  />
                </div>

                <div className="md:col-span-2">
                  <Input
                    label="Chronic diseases (optional)"
                    value={chronicDiseases}
                    onChange={(e) => setChronicDiseases(e.target.value)}
                    error={fieldErrors.chronicDiseases}
                    placeholder="e.g. Diabetes, Hypertension"
                  />
                </div>

                <MedicationsTagInput
                  medications={medications}
                  onChange={setMedications}
                />

              </div>

              <Button type="submit" className="w-full" disabled={!canSubmit}>
                {isLoading ? "Saving…" : "Save changes"}
              </Button>
            </form>
          </div>
        )}
      </main>
    </div>
  );
}
