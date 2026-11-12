import { useState } from "react";
import { useSavePrescription } from "../../../../features/patientRecords/hooks/useSavePrescription";
import { useAuth } from "../../../../features/auth/context/AuthContext";
import { downloadPrescriptionPdf } from "../../../../features/medicationSafety/services/medicationSafetyService";

function calcAge(dob) {
  if (!dob) return null;
  const d = new Date(dob);
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age--;
  return age >= 0 ? age : null;
}

function RxHeader({ patient }) {
  const age = calcAge(patient?.dateOfBirth);
  const today = new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "long", year: "numeric" });
  return (
    <div className="rounded-2xl border border-blue-200 bg-linear-to-br from-blue-600 to-indigo-600 p-6 text-white shadow-lg">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/20 text-sm font-extrabold">Rx</div>
            <p className="text-lg font-extrabold tracking-tight">Medical Prescription</p>
          </div>
          <p className="mt-0.5 text-blue-200 text-xs">MedPilot AI · Clinical Decision Support Platform</p>
        </div>
        <p className="shrink-0 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold text-white/90">{today}</p>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { l: "Patient",     v: patient?.fullName || "—" },
          { l: "Age / Gender",v: `${age != null ? age + " yrs" : "—"} / ${patient?.gender || "—"}` },
          { l: "Blood Group", v: patient?.bloodGroup || "—" },
          { l: "Weight",      v: patient?.weight ? `${patient.weight} kg` : "—" },
        ].map(({ l, v }) => (
          <div key={l} className="rounded-xl bg-white/10 px-3 py-2">
            <p className="text-[9px] font-bold uppercase tracking-widest text-blue-200">{l}</p>
            <p className="mt-0.5 text-sm font-bold">{v}</p>
          </div>
        ))}
      </div>
      {patient?.allergies && (
        <div className="mt-3 rounded-xl border border-red-300/50 bg-red-500/20 px-3 py-2">
          <p className="text-[10px] font-bold uppercase tracking-wider text-red-200">Allergies</p>
          <p className="mt-0.5 text-sm font-semibold text-red-100">{patient.allergies}</p>
        </div>
      )}
    </div>
  );
}

function DrugTable({ prescription, adjustments }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      <div className="border-b border-slate-100 px-5 py-3">
        <h3 className="text-sm font-bold text-slate-900">Prescribed Medications</h3>
        <p className="text-xs text-slate-500">{prescription.length} drug{prescription.length > 1 ? "s" : ""}</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              <th className="px-4 py-2.5 text-left w-6">#</th>
              <th className="px-4 py-2.5 text-left">Drug</th>
              <th className="px-4 py-2.5 text-left">Dose</th>
              <th className="px-4 py-2.5 text-left">Route</th>
              <th className="px-4 py-2.5 text-left">Frequency</th>
              <th className="px-4 py-2.5 text-left">Duration</th>
              <th className="px-4 py-2.5 text-left">Instructions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-50">
            {prescription.map((item, i) => (
              <tr key={item.id} className="hover:bg-slate-50/70">
                <td className="px-4 py-3 text-xs font-medium text-slate-500">{i + 1}</td>
                <td className="px-4 py-3 font-bold text-slate-900">{item.drugName}</td>
                <td className="px-4 py-3 font-semibold text-blue-700">{adjustments[item.id] ?? item.dose}</td>
                <td className="px-4 py-3 text-slate-600">{item.route}</td>
                <td className="px-4 py-3 text-slate-600">{item.frequency}</td>
                <td className="px-4 py-3 text-slate-600">{item.duration}</td>
                <td className="px-4 py-3 text-slate-500 text-xs">{item.notes || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// The drugs and checks the safety rules could not cover, with the tick that the prescriber checked them elsewhere
function UncheckedAcknowledgement({ items, acknowledged, onChange }) {
  const interactionDrugs = [...new Set(items.interactionUnchecked.map((entry) => entry.drug))];
  return (
    <div data-testid="unchecked-acknowledgement" className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
      <p className="font-bold">Not fully checked by the safety rules</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs font-semibold">
        {items.unrecognised.length > 0 && <li>Not in the knowledge base, so no check was made: {items.unrecognised.join(", ")}</li>}
        {items.unrecognisedExisting.length > 0 && <li>Current medicines not in the knowledge base: {items.unrecognisedExisting.join(", ")}</li>}
        {items.doseUnchecked.length > 0 && <li>Dose not checked: {items.doseUnchecked.map((entry) => `${entry.drug} (${entry.reason})`).join("; ")}</li>}
        {interactionDrugs.length > 0 && <li>No interaction rules for: {interactionDrugs.join(", ")}</li>}
      </ul>
      <label className="mt-3 flex cursor-pointer items-start gap-3">
        <input type="checkbox" checked={acknowledged} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-4 w-4 accent-amber-600 shrink-0" />
        <span className="font-semibold">I have checked these in another reference.</span>
      </label>
    </div>
  );
}

export function Step4_GeneratePrescription({
  prescription, patient, adjustments, doctorName, overrides, renalInputs, unchecked = null, aiResolution = null,
  onBack,
}) {
  const { token } = useAuth();
  const [exportError, setExportError] = useState(null);
  const [signed, setSigned]       = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [uncheckedAcknowledged, setUncheckedAcknowledged] = useState(false);
  const { save, saving, saved, recordId, error: saveError, serverUnchecked } = useSavePrescription();
  // what the safety check showed on the earlier steps, or what the server found when it re-checked the final list
  const gaps = serverUnchecked ?? unchecked;
  const readyToSave = signed && confirmed && !saved && !saving && (!gaps || uncheckedAcknowledged);

  const handleSave = async () => {
    // Build final drugs list with any dose adjustments applied
    const drugs = prescription.map((item) => ({
      drugName:  item.drugName,
      dose:      adjustments[item.id] ?? item.dose,
      route:     item.route,
      frequency: item.frequency,
      duration:  item.duration,
      notes:     item.notes || "",
    }));
    await save({
      patientId: patient?.id,
      drugs,
      overrides,
      gfr: renalInputs.gfr === "" ? undefined : Number(renalInputs.gfr),
      hepaticStatus: renalInputs.hepaticStatus,
      isPregnant: renalInputs.isPregnant,
      ...(gaps && uncheckedAcknowledged ? { uncheckedAcknowledged: true } : {}),
      // brand names the AI identified: the server checks them again under their generic names before saving
      ...(aiResolution && Object.keys(aiResolution).length ? { aiResolution } : {}),
    });
  };

  const handleExport = async () => {
    setExportError(null);
    try {
      const blob = await downloadPrescriptionPdf(token, recordId);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `prescription-${recordId}.pdf`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setExportError(e?.message || "Could not download the PDF");
    }
  };

  return (
    <div className="space-y-5">
      {/* Rx header */}
      <RxHeader patient={patient} />

      {/* Drug table */}
      <DrugTable prescription={prescription} adjustments={adjustments} />

      {/* Doctor signature */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
        <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
          <svg className="h-4 w-4 text-blue-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
          </svg>
          Doctor Signature & Approval
        </h3>

        <div className="rounded-xl border border-slate-100 bg-slate-50 px-4 py-3">
          <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Prescribing Doctor</p>
          <p className="mt-0.5 text-sm font-bold text-slate-900">{doctorName || "—"}</p>
        </div>

        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-blue-100 bg-blue-50/60 px-4 py-3">
          <input type="checkbox" checked={signed} onChange={(e) => setSigned(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-blue-600 shrink-0" />
          <span className="text-sm font-semibold text-slate-800">
            I, <strong>{doctorName || "the prescribing doctor"}</strong>, confirm that I have reviewed this prescription,
            assessed the patient's clinical status, acknowledged all safety flags, and approve the medications listed above.
          </span>
        </label>

        {gaps && <UncheckedAcknowledgement items={gaps} acknowledged={uncheckedAcknowledged} onChange={setUncheckedAcknowledged} />}

        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-amber-100 bg-amber-50/60 px-4 py-3">
          <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-amber-500 shrink-0" />
          <span className="text-sm font-semibold text-slate-800">
            I confirm this prescription complies with local drug formulary guidelines and institutional protocols.
          </span>
        </label>
      </div>

      {/* Action bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-sm">
        <button type="button" onClick={onBack}
          className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50 transition-all">
          <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </svg>
          Back
        </button>

        <div className="flex flex-wrap gap-3">
          <button type="button"
            disabled={!saved || !recordId}
            title={saved ? "Download the saved prescription as a PDF" : "Save the prescription first"}
            onClick={handleExport}
            className="flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-sm font-bold text-indigo-700 hover:bg-indigo-100 transition-all disabled:cursor-not-allowed disabled:opacity-50">
            <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            Export PDF
          </button>

          <button type="button"
            onClick={() => window.print()}
            className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50 transition-all">
            <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
            </svg>
            Print
          </button>

          <button type="button"
            disabled={!readyToSave}
            onClick={handleSave}
            className={[
              "flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-bold shadow-md transition-all",
              readyToSave
                ? "bg-emerald-600 text-white shadow-emerald-200 hover:bg-emerald-700 active:scale-[0.98]"
                : "cursor-not-allowed bg-slate-200 text-slate-500",
            ].join(" ")}>
            {saving ? (
              <svg className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
              </svg>
            ) : saved ? (
              <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
            ) : (
              <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            )}
            {saved ? "Saved to Record" : saving ? "Saving…" : "Save to Patient Record"}
          </button>
        </div>
      </div>

      {saved && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-3 text-sm font-bold text-emerald-700">
          <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          Prescription saved to {patient?.fullName}&apos;s record successfully.
        </div>
      )}
      {exportError && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-5 py-3 text-sm font-semibold text-red-700">
          {exportError}
        </div>
      )}
      {saveError && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-5 py-3 text-sm font-semibold text-red-700">
          {saveError}
        </div>
      )}
    </div>
  );
}
