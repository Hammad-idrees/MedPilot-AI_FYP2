import { AppShell } from "../../../layouts/AppShell";
import { Alert } from "../../../components/ui/Alert";
import { useMemo, useState } from "react";
import { useAdminUsers } from "../../../features/adminUsers/hooks/useAdminUsers";
import { useAdminUserUpdate } from "../../../features/adminUsers/hooks/useAdminUserMutations";
import { MANAGED_ROLES, roleLabel } from "../../../features/adminUsers/roles";
import { roleMeta } from "../../../features/adminUsers/roleMeta";
import { NurseDoctorsEditor } from "../../../features/adminUsers/components/NurseDoctorsEditor";

// ── tiny shared primitives ────────────────────────────────────────────────────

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

function IconInput({
  label,
  icon,
  id,
  type = "text",
  value,
  onChange,
  required,
  error,
  placeholder,
  disabled,
}) {
  return (
    <div className="space-y-1.5">
      <label className="text-[12.5px] font-medium text-slate-700">
        {label} {required && <span className="text-red-500">*</span>}
      </label>
      <div className="relative">
        <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-slate-500">
          {icon}
        </span>
        <input
          id={id}
          type={type}
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          disabled={disabled}
          className={[
            "w-full rounded-lg border bg-white py-2 pl-8 pr-3 text-sm text-slate-800 outline-none transition",
            "placeholder:text-slate-400 disabled:bg-slate-50 disabled:text-slate-400",
            error
              ? "border-red-400 focus:ring-2 focus:ring-red-200"
              : "border-slate-200 focus:border-blue-400 focus:ring-2 focus:ring-blue-100",
          ].join(" ")}
        />
      </div>
      {error && <p className="text-xs text-red-500">{error}</p>}
    </div>
  );
}

// ── tiny SVG icons ────────────────────────────────────────────────────────────
const I = (d) => () => (
  <svg
    className="h-3.5 w-3.5"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
  >
    {d}
  </svg>
);

const IconUser = I(
  <>
    <circle cx="12" cy="7" r="4" />
    <path d="M5.5 21a8.5 8.5 0 0 1 13 0" />
  </>,
);
const IconMail = I(
  <>
    <rect x="2" y="4" width="20" height="16" rx="2" />
    <path d="m2 7 10 7 10-7" />
  </>,
);
const IconLock = I(
  <>
    <rect x="3" y="11" width="18" height="11" rx="2" />
    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
  </>,
);
const IconPhone = I(
  <path d="M22 16.92v3a2 2 0 0 1-2.18 2A19.79 19.79 0 0 1 2.08 4.18 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.72 12.8 12.8 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.8 12.8 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />,
);
const IconHospital = I(
  <>
    <rect x="2" y="7" width="20" height="14" rx="1" />
    <path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2" />
    <path strokeLinecap="round" d="M12 11v6m-3-3h6" />
  </>,
);
const IconBadge = I(
  <>
    <rect x="4" y="4" width="16" height="16" rx="2" />
    <path strokeLinecap="round" d="M8 10h8M8 14h5" />
  </>,
);
const IconStethoscope = I(
  <>
    <path
      strokeLinecap="round"
      d="M4.5 5.5A2.5 2.5 0 0 0 7 8v4a5 5 0 0 0 10 0V8a2.5 2.5 0 0 0-5 0"
    />
    <circle cx="17" cy="17" r="3" />
    <path strokeLinecap="round" d="M14.5 17H14" />
  </>,
);
const IconSearch = I(
  <>
    <circle cx="11" cy="11" r="8" />
    <path strokeLinecap="round" d="m21 21-4.35-4.35" />
  </>,
);
const IconFilter = I(
  <path
    strokeLinecap="round"
    strokeLinejoin="round"
    d="M3 6h18M7 12h10M11 18h2"
  />,
);
const IconRefresh = I(
  <path
    strokeLinecap="round"
    d="M4 4v5h5M20 20v-5h-5M4 9a9 9 0 0 1 15-6.7M20 15a9 9 0 0 1-15 6.7"
  />,
);
const IconSave = I(
  <>
    <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
    <path d="M17 21v-8H7v8M7 3v5h8" />
  </>,
);


// ── main page ─────────────────────────────────────────────────────────────────
export function AdminEditUserPage() {
  const [roleFilter, setRoleFilter] = useState("");
  const [search, setSearch] = useState("");
  const [selectedUserId, setSelectedUserId] = useState("");

  const { users, byId, isLoading, error, refresh } = useAdminUsers({
    role: roleFilter || undefined,
  });
  const {
    update,
    isLoading: saving,
    error: saveError,
    fieldErrors,
    success,
    clearStatus,
  } = useAdminUserUpdate();

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) =>
      [
        u.fullName,
        u.email,
        u.hospital,
        u.role,
        u.doctorProfile?.specialization,
      ].some((v) => v?.toLowerCase().includes(q)),
    );
  }, [users, search]);

  const selectedUser = byId.get(String(selectedUserId)) || null;
  const meta = roleMeta(selectedUser?.role);

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [hospital, setHospital] = useState("");
  const [password, setPassword] = useState("");
  const [specialization, setSpecialization] = useState("");
  const [licenceNumber, setLicenceNumber] = useState("");

  // Reset the form from the server's copy whenever that copy changes (a different user, or the list reloaded after a save).
  const [formSource, setFormSource] = useState(null);
  if (selectedUser && selectedUser !== formSource) {
    setFormSource(selectedUser);
    setFullName(selectedUser.fullName || "");
    setEmail(selectedUser.email || "");
    setPhoneNumber(selectedUser.phoneNumber || "");
    setHospital(selectedUser.hospital || "");
    setPassword("");
    setSpecialization(selectedUser.doctorProfile?.specialization || "");
    setLicenceNumber(selectedUser.doctorProfile?.licenceNumber || "");
  }

  const onSave = async (e) => {
    e.preventDefault();
    if (!selectedUserId) return;
    await update(Number(selectedUserId), {
      fullName: fullName || undefined,
      email: email || undefined,
      phoneNumber: phoneNumber || undefined,
      hospital: hospital || undefined,
      password: password || undefined,
      ...(selectedUser?.role === "DOCTOR"
        ? {
            specialization: specialization || undefined,
            licenceNumber: licenceNumber || undefined,
          }
        : {}),
    });
    await refresh();
  };

  return (
    <AppShell>
      <div className="space-y-6">
        {/* ── page header ── */}
        <div className="relative overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm">
          <div className="h-1.5 w-full bg-linear-to-r from-[#1E40AF] to-[#0EA5E9]" />
          <div className="flex flex-wrap items-center justify-between gap-4 p-6">
            <div>
              <h1 className="text-lg font-bold text-slate-900">
                Edit user details
              </h1>
              <p className="mt-0.5 text-xs text-slate-500">
                Select an account and update its information.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                onClick={clearStatus}
                disabled={saving}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50 disabled:opacity-50"
              >
                Clear status
              </button>
              <button
                onClick={refresh}
                disabled={isLoading}
                className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50 disabled:opacity-50"
              >
                <IconRefresh />
                {isLoading ? "Loading…" : "Refresh"}
              </button>
            </div>
          </div>
        </div>

        {/* ── alerts ── */}
        {error && (
          <Alert tone="error" title="Could not load users">
            {error.message || "Request failed"}
          </Alert>
        )}
        {saveError && (
          <Alert tone="error" title="Save failed">
            {saveError.message || "Request failed"}
          </Alert>
        )}
        {success && (
          <Alert tone="success" title="Saved">
            {success.message || "User updated successfully"}
          </Alert>
        )}

        {/* ── two-column layout ── */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* left – user picker */}
          <div className="relative overflow-hidden rounded-2xl border border-slate-100 bg-white p-6 shadow-sm space-y-4">
            <div className="h-1.5 w-full absolute top-0 inset-x-0 bg-linear-to-r from-slate-200 to-slate-300 rounded-t-2xl" />
            <p className="pt-1 text-sm font-semibold text-slate-900">
              Select user
            </p>

            {/* role filter pills */}
            <div className="flex flex-wrap gap-2">
              {["", ...MANAGED_ROLES.map((role) => role.value)].map((r) => (
                <button
                  key={r}
                  onClick={() => {
                    setRoleFilter(r);
                    setSelectedUserId("");
                  }}
                  className={[
                    "rounded-full px-3 py-1 text-xs font-medium transition ring-1",
                    roleFilter === r
                      ? "bg-blue-600 text-white ring-blue-600"
                      : "bg-white text-slate-600 ring-slate-200 hover:ring-slate-300",
                  ].join(" ")}
                >
                  {r === "" ? "All" : roleLabel(r)}
                </button>
              ))}
            </div>

            {/* search */}
            <div className="relative">
              <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-slate-500">
                <IconSearch />
              </span>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by name, email, hospital…"
                className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-8 pr-3 text-sm outline-none transition placeholder:text-slate-400 focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
              />
            </div>

            {/* user list */}
            <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-100 divide-y divide-slate-50">
              {filteredUsers.length === 0 && (
                <p className="p-4 text-center text-xs text-slate-500">
                  No users found
                </p>
              )}
              {filteredUsers.slice(0, 200).map((u) => {
                const m = roleMeta(u.role);
                const active = String(u.id) === String(selectedUserId);
                return (
                  <button
                    key={u.id}
                    onClick={() => setSelectedUserId(String(u.id))}
                    className={[
                      "flex w-full items-center gap-3 px-4 py-3 text-left transition",
                      active ? "bg-blue-50" : "hover:bg-slate-50",
                    ].join(" ")}
                  >
                    <div
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-linear-to-br ${m.grad} text-[10px] font-bold text-white`}
                    >
                      {(u.fullName || "?")[0].toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-slate-800">
                        {u.fullName}
                      </p>
                      <p className="truncate text-xs text-slate-500">
                        {u.email}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ring-1 ${m.badge}`}
                    >
                      {m.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* right – edit form */}
          <div className="relative overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm">
            <div
              className={`h-1.5 w-full bg-linear-to-r ${selectedUser ? meta.grad : "from-slate-200 to-slate-300"}`}
            />
            <div className="p-6">
              {/* selected user chip */}
              {selectedUser ? (
                <div className="mb-5 flex items-center gap-3">
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-linear-to-br ${meta.grad} font-bold text-white`}
                  >
                    {selectedUser.fullName[0].toUpperCase()}
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      {selectedUser.fullName}
                    </p>
                    <p className="text-xs text-slate-500">
                      {selectedUser.email}
                    </p>
                  </div>
                  <span
                    className={`ml-auto rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ring-1 ${meta.badge}`}
                  >
                    {meta.label}
                  </span>
                </div>
              ) : (
                <p className="mb-5 text-sm text-slate-500">
                  Pick a user on the left to edit.
                </p>
              )}

              <form onSubmit={onSave} className="space-y-4">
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
                    disabled={!selectedUser}
                  />
                  <IconInput
                    label="Email"
                    icon={<IconMail />}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    error={fieldErrors.email}
                    type="email"
                    placeholder="jane@hospital.com"
                    disabled={!selectedUser}
                  />
                  <IconInput
                    label="Phone number"
                    icon={<IconPhone />}
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    required
                    error={fieldErrors.phoneNumber}
                    placeholder="+92 300 0000000"
                    disabled={!selectedUser}
                  />
                  <IconInput
                    label="Hospital"
                    icon={<IconHospital />}
                    value={hospital}
                    onChange={(e) => setHospital(e.target.value)}
                    required
                    error={fieldErrors.hospital}
                    placeholder="City General Hospital"
                    disabled={!selectedUser}
                  />
                  <div className="md:col-span-2">
                    <IconInput
                      label="Reset password (optional)"
                      icon={<IconLock />}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      type="password"
                      error={fieldErrors.password}
                      placeholder="Leave empty to keep current"
                      disabled={!selectedUser}
                    />
                  </div>
                </div>

                {selectedUser?.role === "NURSE" && (
                  <>
                    <SectionDivider label="Doctors" />
                    <NurseDoctorsEditor
                      key={`${selectedUser.id}-${(selectedUser.nurseLinks ?? []).map((l) => l.doctor.id).join(",")}`}
                      nurse={selectedUser}
                      onSaved={refresh}
                    />
                  </>
                )}

                {selectedUser?.role === "DOCTOR" && (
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
                )}

                <button
                  type="submit"
                  disabled={!selectedUserId || saving}
                  className={[
                    "mt-1 flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold text-white shadow-md transition",
                    selectedUserId && !saving
                      ? `bg-linear-to-r ${meta.grad} hover:opacity-90`
                      : "cursor-not-allowed bg-slate-200 text-slate-500 shadow-none",
                  ].join(" ")}
                >
                  {saving ? (
                    <>
                      <svg
                        className="h-4 w-4 animate-spin"
                        viewBox="0 0 24 24"
                        fill="none"
                      >
                        <circle
                          className="opacity-25"
                          cx="12"
                          cy="12"
                          r="10"
                          stroke="currentColor"
                          strokeWidth="4"
                        />
                        <path
                          className="opacity-75"
                          fill="currentColor"
                          d="M4 12a8 8 0 0 1 8-8v8z"
                        />
                      </svg>{" "}
                      Saving…
                    </>
                  ) : (
                    <>
                      <IconSave /> Save changes
                    </>
                  )}
                </button>
              </form>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
