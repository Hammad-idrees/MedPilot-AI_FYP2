import { useState } from "react";
import { Button } from "../../../components/ui/Button";
import { inDaysLocalIso, todayLocalIso } from "../../../utils/dates";

const fieldClass =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100";

const todayIso = todayLocalIso;
const inDaysIso = inDaysLocalIso;

/**
 * @param {{id:number, fullName?:string}} [fixedPatient] set when the follow-up is about a known patient (from an alert)
 * @param {Array<{id:number, fullName:string}>} [patients] choices when no patient is fixed
 * @param {{sourceType:string, sourceId:number}} [source] what the follow-up came from
 * @param {string} [initialTask] suggested wording the doctor can edit
 */
export function FollowUpForm({ fixedPatient, patients = [], source, initialTask = "", busy, onSubmit, onCancel }) {
  const [patientId, setPatientId] = useState(fixedPatient?.id ?? "");
  const [task, setTask] = useState(initialTask);
  const [dueDate, setDueDate] = useState(inDaysIso(7));

  const trimmed = task.trim();
  const valid = Boolean(patientId) && trimmed.length >= 3 && trimmed.length <= 500 && dueDate >= todayIso();

  const submit = (e) => {
    e.preventDefault();
    if (!valid) return;
    onSubmit({ patientId: Number(patientId), task: trimmed, dueDate, ...(source ?? {}) });
  };

  return (
    <form onSubmit={submit} className="grid gap-3 md:grid-cols-[1fr_2fr_auto]" aria-label="New follow-up">
      {fixedPatient ? (
        <div className="self-end text-sm text-slate-600">Patient: {fixedPatient.fullName ?? `#${fixedPatient.id}`}</div>
      ) : (
        <label className="space-y-1">
          <span className="text-[12px] font-medium text-slate-600">Patient</span>
          <select className={fieldClass} value={patientId} onChange={(e) => setPatientId(e.target.value)}>
            <option value="">Choose a patient</option>
            {patients.map((p) => (
              <option key={p.id} value={p.id}>
                {p.fullName}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="space-y-1">
        <span className="text-[12px] font-medium text-slate-600">What needs to happen</span>
        <input className={fieldClass} value={task} maxLength={500} onChange={(e) => setTask(e.target.value)} placeholder="e.g. Repeat potassium in 48 hours" />
      </label>
      <label className="space-y-1">
        <span className="text-[12px] font-medium text-slate-600">Due</span>
        <input className={fieldClass} type="date" min={todayIso()} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
      </label>
      <div className="flex gap-2 md:col-span-3">
        <Button type="submit" disabled={busy || !valid}>
          Save follow-up
        </Button>
        {onCancel ? (
          <Button variant="secondary" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  );
}
