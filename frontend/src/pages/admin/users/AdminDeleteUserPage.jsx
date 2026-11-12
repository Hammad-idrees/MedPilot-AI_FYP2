import { AppShell } from "../../../layouts/AppShell";
import { Alert } from "../../../components/ui/Alert";
import { Button } from "../../../components/ui/Button";
import { Input } from "../../../components/ui/Input";
import { Select } from "../../../components/ui/Select";
import { useMemo, useState } from "react";
import { useAdminUsers } from "../../../features/adminUsers/hooks/useAdminUsers";
import { useAdminUserDelete } from "../../../features/adminUsers/hooks/useAdminUserMutations";
import { MANAGED_ROLES, roleLabel } from "../../../features/adminUsers/roles";

export function AdminDeleteUserPage() {
  const [roleFilter, setRoleFilter] = useState("");
  const [search, setSearch] = useState("");
  const [selectedUserId, setSelectedUserId] = useState("");
  const [confirmText, setConfirmText] = useState("");

  const { users, byId, isLoading, error, refresh } = useAdminUsers({
    role: roleFilter || undefined,
  });
  const {
    remove,
    isLoading: deleting,
    error: deleteError,
    success,
    clearStatus,
  } = useAdminUserDelete();

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) => {
      const name = (u.fullName || "").toLowerCase();
      const email = (u.email || "").toLowerCase();
      const hosp = (u.hospital || "").toLowerCase();
      const role = (u.role || "").toLowerCase();
      const spec = (u.doctorProfile?.specialization || "").toLowerCase();
      return (
        name.includes(q) ||
        email.includes(q) ||
        hosp.includes(q) ||
        role.includes(q) ||
        spec.includes(q)
      );
    });
  }, [users, search]);

  const userOptions = filteredUsers.slice(0, 200).map((u) => ({
    value: String(u.id),
    label: `${u.fullName} • ${u.role} • ${u.email}`,
  }));

  const selectedUser = byId.get(String(selectedUserId)) || null;

  const canDelete =
    Boolean(selectedUserId) &&
    confirmText.trim().toUpperCase() === "DELETE" &&
    !deleting;

  const onDelete = async () => {
    if (!selectedUserId) return;
    await remove(Number(selectedUserId));
    setSelectedUserId("");
    setConfirmText("");
    await refresh();
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="relative overflow-hidden rounded-2xl border border-rose-100 bg-linear-to-br from-white via-rose-50/50 to-orange-50/60 p-6 shadow-sm">
          <div
            className="pointer-events-none absolute -right-10 -top-10 h-44 w-44 rounded-full bg-rose-300/20 blur-3xl"
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute -bottom-20 right-24 h-52 w-52 rounded-full bg-orange-300/20 blur-3xl"
            aria-hidden="true"
          />
          <div className="relative flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-rose-600">
                User management
              </div>
              <div className="mt-1 text-xl font-bold text-(--text)">Delete user</div>
              <div className="mt-2 max-w-2xl text-sm text-(--muted)">
                Remove staff and student accounts. This action is sensitive
                and may be blocked if user records are still referenced.
              </div>
            </div>
            <div className="flex gap-3">
              <Button
                variant="secondary"
                onClick={clearStatus}
                disabled={deleting}
                className="border-slate-200 bg-white hover:bg-slate-50"
              >
                Clear status
              </Button>
              <Button
                variant="secondary"
                onClick={refresh}
                disabled={isLoading}
                className="border-rose-200 bg-white text-rose-700 hover:bg-rose-50"
              >
                {isLoading ? "Loading..." : "Refresh list"}
              </Button>
            </div>
          </div>
        </div>

        {error ? (
          <Alert tone="error" title="Could not load users">
            {error.message || "Request failed"}
          </Alert>
        ) : null}

        {success ? (
          <Alert tone="success" title="Deleted">
            {success.message || "User deleted successfully"}
          </Alert>
        ) : null}

        {deleteError ? (
          <Alert tone="error" title="Delete failed">
            {deleteError.message || "Request failed"}
          </Alert>
        ) : null}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm space-y-4">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-700 ring-1 ring-blue-100">
                <svg
                  className="h-4 w-4"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="7" r="4" />
                  <path d="M5.5 21a8.5 8.5 0 0 1 13 0" />
                </svg>
              </div>
              <div className="text-sm font-semibold text-(--text)">Select user</div>
            </div>

            <Select
              label="Role filter"
              value={roleFilter}
              onChange={(e) => {
                setRoleFilter(e.target.value);
                setSelectedUserId("");
              }}
              options={MANAGED_ROLES}
              placeholder="All roles"
            />

            <Input
              label="Search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name, email, hospital, specialization..."
            />

            <Select
              label="User"
              value={selectedUserId}
              onChange={(e) => {
                setSelectedUserId(e.target.value);
                setConfirmText("");
              }}
              options={userOptions}
              placeholder={userOptions.length ? "Select a user" : "No users found"}
            />

            {selectedUser ? (
              <div className="rounded-xl border border-blue-100 bg-blue-50/40 p-3.5 text-sm text-(--text)">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold">{selectedUser.fullName}</div>
                  <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-blue-700 ring-1 ring-blue-100">
                    {roleLabel(selectedUser.role)}
                  </span>
                </div>
                <div className="mt-1 text-(--muted)">{selectedUser.email}</div>
                <div className="text-(--muted)">{selectedUser.hospital}</div>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-3 text-sm text-(--muted)">
                Pick a user to delete.
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-rose-100 bg-white p-6 shadow-sm space-y-4">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-50 text-rose-700 ring-1 ring-rose-100">
                <svg
                  className="h-4 w-4"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  aria-hidden="true"
                >
                  <path d="M3 6h18" />
                  <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                  <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                </svg>
              </div>
              <div className="text-sm font-semibold text-(--text)">
                Confirm delete
              </div>
            </div>

            <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3">
              <div className="text-xs font-semibold uppercase tracking-wide text-rose-700">
                Danger zone
              </div>
              <div className="mt-1 text-sm text-rose-800">
                This operation permanently removes the selected account.
              </div>
            </div>

            <Alert tone="warning" title="Important">
              Backend safety checks may block deletion if patient records still
              reference this user.
            </Alert>

            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
              <div className="text-xs text-slate-500">
                Type <span className="font-semibold text-slate-800">DELETE</span>{" "}
                to unlock the action.
              </div>
            </div>

            <Input
              label='Type "DELETE" to confirm'
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder="DELETE"
              required
            />

            <Button variant="danger" className="w-full" disabled={!canDelete} onClick={onDelete}>
              {deleting ? "Deleting..." : "Delete user"}
            </Button>
          </div>
        </div>
      </div>
    </AppShell>
  );
}

