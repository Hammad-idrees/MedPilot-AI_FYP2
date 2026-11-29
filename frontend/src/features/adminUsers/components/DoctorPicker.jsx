import { useAdminUsers } from "../hooks/useAdminUsers";

/**
 * Checkboxes for the doctors a nurse works for. A nurse sees only the patients assigned to these doctors, so at least one is needed.
 * `selected` is a list of doctor ids; `onChange` receives the new list.
 */
export function DoctorPicker({ selected, onChange, error, idPrefix = "doctor-picker" }) {
  const { users: doctors, isLoading, error: loadError } = useAdminUsers({ role: "DOCTOR" });

  const toggle = (id) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);

  return (
    <fieldset className="space-y-2">
      <legend className="text-[12.5px] font-medium text-slate-700">
        Doctors this nurse works for <span className="text-red-500">*</span>
      </legend>
      <p className="text-xs text-slate-500">The nurse can open only the patients assigned to these doctors.</p>

      {loadError ? (
        <p role="alert" className="text-xs text-red-500">
          The doctors could not be loaded.
        </p>
      ) : isLoading && doctors.length === 0 ? (
        <div className="h-10 animate-pulse rounded-lg bg-slate-100" />
      ) : doctors.length === 0 ? (
        <p className="text-xs text-slate-600">There are no doctor accounts yet. Create a doctor first.</p>
      ) : (
        <ul className="max-h-44 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2">
          {doctors.map((d) => {
            const id = `${idPrefix}-${d.id}`;
            return (
              <li key={d.id}>
                <label htmlFor={id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm text-slate-800 hover:bg-slate-50">
                  <input id={id} type="checkbox" checked={selected.includes(d.id)} onChange={() => toggle(d.id)} className="h-4 w-4 rounded border-slate-300" />
                  <span>
                    {d.fullName}
                    {d.doctorProfile?.specialization ? <span className="text-slate-500"> · {d.doctorProfile.specialization}</span> : null}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      )}
      {error ? <p className="text-xs text-red-500">{error}</p> : null}
    </fieldset>
  );
}
