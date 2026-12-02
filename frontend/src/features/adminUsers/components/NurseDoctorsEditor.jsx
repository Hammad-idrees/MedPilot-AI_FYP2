import { useState } from "react";
import { useAuth } from "../../auth/context/AuthContext";
import { adminSetNurseDoctors } from "../services/adminUsersService";
import { DoctorPicker } from "./DoctorPicker";

/** Changes which doctors a nurse works for. Mount it with a key that changes when the nurse's links do, so it starts from what is stored. */
export function NurseDoctorsEditor({ nurse, onSaved }) {
  const { token } = useAuth();
  const [selected, setSelected] = useState(() => (nurse.nurseLinks ?? []).map((l) => l.doctor.id));
  const [state, setState] = useState({ saving: false, error: null, saved: false });

  const save = async () => {
    setState({ saving: true, error: null, saved: false });
    try {
      await adminSetNurseDoctors(token, nurse.id, selected);
      setState({ saving: false, error: null, saved: true });
      onSaved?.();
    } catch (e) {
      setState({ saving: false, error: e?.data?.errors?.[0]?.message || e?.message || "The doctors could not be saved", saved: false });
    }
  };

  return (
    <div className="space-y-3">
      <DoctorPicker selected={selected} onChange={(ids) => { setSelected(ids); setState((s) => ({ ...s, saved: false })); }} idPrefix={`nurse-${nurse.id}-doctor`} />
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={save}
          disabled={state.saving || selected.length === 0}
          className="rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:opacity-60"
        >
          {state.saving ? "Saving…" : "Save doctors"}
        </button>
        {state.saved ? <span role="status" className="text-xs font-semibold text-green-700">Saved</span> : null}
        {state.error ? <span role="alert" className="text-xs font-semibold text-red-700">{state.error}</span> : null}
      </div>
    </div>
  );
}
