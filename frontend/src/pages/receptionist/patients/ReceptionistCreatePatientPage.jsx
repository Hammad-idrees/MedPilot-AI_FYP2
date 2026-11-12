import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Alert } from "../../../components/ui/Alert";
import { Button } from "../../../components/ui/Button";
import { Input } from "../../../components/ui/Input";
import { Select } from "../../../components/ui/Select";
import { useAuth } from "../../../features/auth/context/AuthContext";
import { useCreatePatient } from "../../../features/patients/hooks/useCreatePatient";
import { ReceptionistTopNavbar } from "../dashboard/components/ReceptionistTopNavbar";
import { MedicationsTagInput } from "./components/MedicationsTagInput";

const genderOptions = [
  { value: "MALE", label: "Male" },
  { value: "FEMALE", label: "Female" },
  { value: "OTHER", label: "Other" },
];

const bloodGroupOptions = [
  "A+",
  "A-",
  "B+",
  "B-",
  "AB+",
  "AB-",
  "O+",
  "O-",
].map((g) => ({ value: g, label: g }));

export function ReceptionistCreatePatientPage() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { submit, isLoading, error, fieldErrors, success, clearStatus } =
    useCreatePatient();

  const [fullName, setFullName] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [gender, setGender] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [cnic, setCnic] = useState("");
  const [bloodGroup, setBloodGroup] = useState("");
  const [weight, setWeight] = useState("");
  const [heightCm, setHeightCm] = useState("");
  const [allergies, setAllergies] = useState("");
  const [chronicDiseases, setChronicDiseases] = useState("");
  const [medications, setMedications] = useState([]);

  const payload = useMemo(
    () => ({
      fullName,
      dateOfBirth,
      gender,
      phoneNumber,
      cnic,
      bloodGroup,
      weight: weight.trim() ? Number(weight) : undefined,
      heightCm: heightCm.trim() ? Number(heightCm) : undefined,
      allergies: allergies?.trim() ? allergies : undefined,
      chronicDiseases: chronicDiseases?.trim() ? chronicDiseases : undefined,
      currentMedications: medications.length > 0 ? medications : undefined,
    }),
    [
      fullName,
      dateOfBirth,
      gender,
      phoneNumber,
      cnic,
      bloodGroup,
      weight,
      heightCm,
      allergies,
      chronicDiseases,
      medications,
    ],
  );

  const canSubmit =
    fullName &&
    dateOfBirth &&
    gender &&
    phoneNumber &&
    cnic &&
    bloodGroup &&
    !isLoading;

  const duplicates =
    error?.data?.code === "POSSIBLE_DUPLICATE" ? error.data.duplicates || [] : null;

  const trySubmit = async (extra) => {
    try {
      await submit({ ...payload, ...extra });
    } catch {
      // surfaced through the hook's error state
    }
  };

  const onSubmit = (e) => {
    e.preventDefault();
    return trySubmit();
  };

  return (
    <div className="min-h-screen bg-(--bg)">
      <ReceptionistTopNavbar user={user} onLogout={logout} />
      <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6 md:px-8 md:py-8">
        <div className="rounded-2xl border border-blue-100 bg-linear-to-br from-[#EFF6FF] via-white to-[#DBEAFE] p-6 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="text-lg font-semibold text-(--text)">
                Add patient
              </div>
              <div className="mt-2 text-sm text-(--muted)">
                Enter basic patient information. (More fields will be added in
                future iterations.)
              </div>
            </div>
            <Button
              variant="secondary"
              onClick={clearStatus}
              disabled={isLoading}
            >
              Clear status
            </Button>
          </div>
        </div>

        {success ? (
          <Alert tone="success" title="Patient created">
            <div className="text-sm">
              <div>
                <span className="font-medium">Patient ID:</span>{" "}
                {success?.patient?.id}
              </div>
              <div>
                <span className="font-medium">Name:</span>{" "}
                {success?.patient?.fullName}
              </div>
              <div className="mt-3 flex flex-wrap gap-3">
                <Button
                  onClick={() =>
                    navigate("/receptionist/patients/assign", {
                      state: { patientId: success?.patient?.id },
                    })
                  }
                >
                  Assign to doctor
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => window.location.reload()}
                >
                  Add another patient
                </Button>
              </div>
            </div>
          </Alert>
        ) : null}

        {duplicates ? (
          <Alert tone="warning" title="This patient may already exist">
            <ul className="mt-1 space-y-1 text-sm">
              {duplicates.map((d) => (
                <li key={d.id}>
                  <span className="font-medium">{d.fullName}</span> (ID {d.id}, CNIC {d.cnic}) —{" "}
                  {d.reason}
                </li>
              ))}
            </ul>
            <div className="mt-3 flex flex-wrap gap-3">
              <Button
                variant="secondary"
                onClick={() => trySubmit({ confirmDuplicate: true })}
                disabled={isLoading}
              >
                Create anyway
              </Button>
              <Button variant="secondary" onClick={clearStatus}>
                Review details
              </Button>
            </div>
          </Alert>
        ) : null}

        {error && !duplicates ? (
          <Alert tone="error" title="Creation failed">
            {error.message || "Request failed"}
          </Alert>
        ) : null}

        <div className="rounded-2xl border border-(--border) bg-(--card) p-6 shadow-sm">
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
              {isLoading ? "Saving..." : "Create patient"}
            </Button>
          </form>
        </div>
      </main>
    </div>
  );
}
