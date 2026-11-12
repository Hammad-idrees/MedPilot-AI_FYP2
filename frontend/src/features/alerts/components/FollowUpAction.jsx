import { useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../../auth/context/AuthContext";
import { createFollowUp } from "../services/alertsService";
import { FollowUpForm } from "./FollowUpForm";

/**
 * A button that opens the follow-up form for a record the doctor just saved or produced.
 * @param {{id:number, fullName?:string}} patient
 * @param {{sourceType:string, sourceId:number}|null} source the saved record the follow-up comes from; nothing renders without one
 * @param {string} [initialTask] suggested wording, editable
 */
export function FollowUpAction({ patient, source, initialTask = "" }) {
  const { token } = useAuth();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);

  if (!source || !patient) return null;

  const submit = async (payload) => {
    setBusy(true);
    setError(null);
    try {
      await createFollowUp(token, payload);
      setSaved(true);
      setOpen(false);
    } catch (e) {
      setError(e?.message || "Could not save the follow-up");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
      {!open ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          {saved ? (
            <p role="status" className="text-sm font-semibold text-emerald-700">
              Follow-up saved.{" "}
              <Link to="/doctor/alerts" className="font-semibold text-blue-700 hover:underline">
                See your follow-ups
              </Link>
            </p>
          ) : (
            <p className="text-xs text-slate-500">Need to check this again later? Set a reminder with a due date.</p>
          )}
          <button
            type="button"
            onClick={() => {
              setSaved(false);
              setOpen(true);
            }}
            className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-700 transition hover:bg-blue-100"
          >
            Add follow-up
          </button>
        </div>
      ) : (
        <FollowUpForm fixedPatient={patient} source={source} initialTask={initialTask} busy={busy} onSubmit={submit} onCancel={() => setOpen(false)} />
      )}
      {error ? (
        <p role="alert" className="text-xs font-semibold text-red-700">
          {error}
        </p>
      ) : null}
    </div>
  );
}
