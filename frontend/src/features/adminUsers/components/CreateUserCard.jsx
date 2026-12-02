import { useId, useMemo, useState } from "react";
import { Alert } from "../../../components/ui/Alert";
import { Input } from "../../../components/ui/Input";
import { useAdminUserCreate } from "../hooks/useAdminUserCreate";
import { DoctorPicker } from "./DoctorPicker";

function IconDoctor() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M6 3v6a6 6 0 0 0 12 0V3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="18" cy="13" r="2.5" stroke="currentColor" strokeWidth="2" />
      <circle cx="6"  cy="13" r="2.5" stroke="currentColor" strokeWidth="2" />
      <path d="M12 9v4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M10 21.5c0-2.5 1-4 2-4s2 1.5 2 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function IconReceptionist() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <circle cx="9" cy="7" r="4" stroke="currentColor" strokeWidth="2" />
      <path d="M22 11h-6m3-3v6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function SectionDivider({ label }) {
  return (
    <div className="flex items-center gap-2 pt-1">
      <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500">
        {label}
      </span>
      <div className="h-px flex-1 bg-slate-100" />
    </div>
  );
}

function FieldIcon({ children }) {
  return (
    <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-slate-500">
      {children}
    </span>
  );
}

function IconUser() {
  return (
    <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="12" cy="7" r="4" /><path d="M5.5 21a8.5 8.5 0 0 1 13 0" />
    </svg>
  );
}
function IconMail() {
  return (
    <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="2" y="4" width="20" height="16" rx="2" /><path d="m2 7 10 7 10-7" />
    </svg>
  );
}
function IconLock() {
  return (
    <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </svg>
  );
}
function IconPhone() {
  return (
    <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M22 16.92v3a2 2 0 0 1-2.18 2A19.79 19.79 0 0 1 2.08 4.18 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.72 12.8 12.8 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.8 12.8 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
    </svg>
  );
}
function IconHospital() {
  return (
    <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="2" y="7" width="20" height="14" rx="1" /><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2" /><path d="M12 11v6m-3-3h6" strokeLinecap="round" />
    </svg>
  );
}
function IconBadge() {
  return (
    <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="4" y="4" width="16" height="16" rx="2" /><path d="M8 10h8M8 14h5" strokeLinecap="round" />
    </svg>
  );
}
function IconStethoscope() {
  return (
    <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M4.5 5.5A2.5 2.5 0 0 0 7 8v4a5 5 0 0 0 10 0V8a2.5 2.5 0 0 0-5 0" strokeLinecap="round" />
      <circle cx="17" cy="17" r="3" />
      <path d="M14.5 17H14" strokeLinecap="round" />
    </svg>
  );
}

function IconInput({ label, icon, id, type = "text", value, onChange, required, error, placeholder }) {
  // Five of these cards share a page, so an id made from the label alone ("full-name") would repeat and every label would
  // point at the first card's field.
  const generatedId = useId();
  const inputId = id || generatedId;
  return (
    <div className="space-y-1.5">
      <label htmlFor={inputId} className="text-[12.5px] font-medium text-slate-700">
        {label} {required ? <span className="text-red-500">*</span> : null}
      </label>
      <div className="relative">
        <FieldIcon>{icon}</FieldIcon>
        <input
          id={inputId}
          type={type}
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          aria-invalid={Boolean(error)}
          className={[
            "w-full rounded-lg border bg-white py-2 pl-8 pr-3 text-sm text-slate-800 outline-none transition",
            "placeholder:text-slate-400",
            error
              ? "border-red-400 focus:ring-2 focus:ring-red-300"
              : "border-slate-200 focus:border-blue-400 focus:ring-2 focus:ring-blue-100",
          ].join(" ")}
        />
      </div>
      {error ? <p className="text-xs text-red-500">{error}</p> : null}
    </div>
  );
}

const roleMeta = {
  DOCTOR: {
    title: "Create Doctor",
    subtitle: "Provision a licensed doctor account with clinical profile.",
    badge: "Doctor",
    icon: <IconDoctor />,
    accent: "blue",
    gradFrom: "from-[#1E40AF]",
    gradTo: "to-[#2563EB]",
    borderColor: "border-blue-100",
    bgGlow: "bg-blue-300/20",
  },
  RECEPTIONIST: {
    title: "Create Receptionist",
    subtitle: "Provision a front-desk receptionist account.",
    badge: "Receptionist",
    icon: <IconReceptionist />,
    accent: "sky",
    gradFrom: "from-[#0369a1]",
    gradTo: "to-[#0EA5E9]",
    borderColor: "border-sky-100",
    bgGlow: "bg-sky-300/20",
  },
};

const staffMeta = (title, subtitle, badge) => ({
  title,
  subtitle,
  badge,
  icon: <IconReceptionist />,
  accent: "slate",
  gradFrom: "from-[#334155]",
  gradTo: "to-[#64748B]",
  borderColor: "border-slate-200",
  bgGlow: "bg-slate-300/20",
});

roleMeta.LAB_ADMIN = staffMeta("Create Lab Administrator", "Can review the audit log and lab reference ranges.", "Lab admin");
roleMeta.RESEARCHER = staffMeta("Create Researcher", "Read-only access to the de-identified dataset.", "Researcher");
roleMeta.STUDENT = staffMeta("Create Student", "Read-only access to fictional demo patients.", "Student");
roleMeta.NURSE = staffMeta("Create Nurse", "Records vitals and labs, fills in the risk profile and runs risk assessments for the patients of the doctors chosen below.", "Nurse");

export function CreateUserCard({ role }) {
  const { create, isLoading, error, fieldErrors, success, clearStatus } =
    useAdminUserCreate();

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [hospital, setHospital] = useState("");
  const [specialization, setSpecialization] = useState("");
  const [licenceNumber, setLicenceNumber] = useState("");
  const [doctorIds, setDoctorIds] = useState([]);

  const meta = roleMeta[role] || roleMeta.RECEPTIONIST;

  const payload = useMemo(() => {
    const base = { fullName, email, password, phoneNumber, hospital };
    if (role === "DOCTOR") return { ...base, specialization, licenceNumber };
    if (role === "NURSE") return { ...base, doctorIds };
    return base;
  }, [role, fullName, email, password, phoneNumber, hospital, specialization, licenceNumber, doctorIds]);

  const canSubmit =
    fullName && email && password && phoneNumber && hospital
      ? role === "DOCTOR"
        ? specialization && licenceNumber
        : role === "NURSE"
          ? doctorIds.length > 0
          : true
      : false;

  const onSubmit = async (e) => {
    e.preventDefault();
    await create(role, payload);
    setPassword("");
    if (role === "NURSE") setDoctorIds([]);
  };

  return (
    <div className={`relative overflow-hidden rounded-2xl border ${meta.borderColor} bg-white shadow-sm`}>
      {/* Glow orb */}
      <div
        className={`pointer-events-none absolute -right-10 -top-10 h-44 w-44 rounded-full ${meta.bgGlow} blur-3xl opacity-70`}
        aria-hidden="true"
      />

      {/* Colour-coded top bar */}
      <div className={`h-1.5 w-full bg-linear-to-r ${meta.gradFrom} ${meta.gradTo}`} />

      <div className="relative p-6">
        {/* Header */}
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-linear-to-br ${meta.gradFrom} ${meta.gradTo} text-white shadow-md`}>
              {meta.icon}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-slate-900">{meta.title}</h2>
                <span className={`rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-blue-700 ring-1 ring-blue-100`}>
                  {meta.badge}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-500">{meta.subtitle}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={clearStatus}
            disabled={isLoading}
            className="shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:opacity-50"
          >
            Clear
          </button>
        </div>

        {/* Feedback */}
        {success ? (
          <div className="mt-4 rounded-xl border border-green-200 bg-green-50 p-3.5">
            <div className="flex items-center gap-2">
              <svg className="h-4 w-4 shrink-0 text-green-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" strokeLinecap="round" />
                <polyline points="22 4 12 14.01 9 11.01" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span className="text-sm font-semibold text-green-800">User created successfully</span>
            </div>
            <div className="mt-1.5 space-y-0.5 pl-6 text-xs text-green-700">
              <div><span className="font-medium">Email: </span>{success?.user?.email}</div>
              <div><span className="font-medium">Role: </span>{success?.user?.role}</div>
            </div>
          </div>
        ) : null}

        {error ? (
          <div className="mt-4">
            <Alert tone="error" title="Creation failed">
              {error.message || "Request failed"}
            </Alert>
          </div>
        ) : null}

        {/* Form */}
        <form className="mt-5 space-y-4" onSubmit={onSubmit}>
          <SectionDivider label="Account info" />
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <IconInput
              label="Full name"
              icon={<IconUser />}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              required
              error={fieldErrors.fullName}
              placeholder="Dr. Jane Smith"
            />
            <IconInput
              label="Email"
              icon={<IconMail />}
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              error={fieldErrors.email}
              placeholder="jane@hospital.com"
            />
            <IconInput
              label="Password"
              icon={<IconLock />}
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              error={fieldErrors.password}
              placeholder="Min. 8 characters"
            />
            <IconInput
              label="Phone number"
              icon={<IconPhone />}
              value={phoneNumber}
              onChange={(e) => setPhoneNumber(e.target.value)}
              required
              error={fieldErrors.phoneNumber}
              placeholder="+92 300 0000000"
            />
            <div className="md:col-span-2">
              <IconInput
                label="Hospital / Clinic"
                icon={<IconHospital />}
                value={hospital}
                onChange={(e) => setHospital(e.target.value)}
                required
                error={fieldErrors.hospital}
                placeholder="City General Hospital"
              />
            </div>
          </div>

          {role === "DOCTOR" ? (
            <>
              <SectionDivider label="Clinical details" />
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <IconInput
                  label="Specialization"
                  icon={<IconStethoscope />}
                  value={specialization}
                  onChange={(e) => setSpecialization(e.target.value)}
                  required
                  error={fieldErrors.specialization}
                  placeholder="e.g. Cardiology"
                />
                <IconInput
                  label="Licence number"
                  icon={<IconBadge />}
                  value={licenceNumber}
                  onChange={(e) => setLicenceNumber(e.target.value)}
                  required
                  error={fieldErrors.licenceNumber}
                  placeholder="PMDC-000000"
                />
              </div>
            </>
          ) : null}

          {role === "NURSE" ? (
            <>
              <SectionDivider label="Doctors" />
              <DoctorPicker selected={doctorIds} onChange={setDoctorIds} error={fieldErrors.doctorIds} idPrefix="create-nurse-doctor" />
            </>
          ) : null}

          <button
            type="submit"
            disabled={isLoading || !canSubmit}
            className={[
              "mt-1 flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold text-white shadow-md transition",
              "focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2",
              canSubmit && !isLoading
                ? `bg-linear-to-r ${meta.gradFrom} ${meta.gradTo} hover:opacity-90 focus-visible:ring-blue-500`
                : "cursor-not-allowed bg-slate-200 text-slate-500 shadow-none",
            ].join(" ")}
          >
            {isLoading ? (
              <>
                <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 0 1 8-8v8z" />
                </svg>
                Creating…
              </>
            ) : (
              <>
                {meta.icon}
                Create {meta.badge}
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
