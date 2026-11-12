import { useMemo, useRef, useState } from "react";
import { PatientProfileSnapshot } from "./PatientProfileSnapshot";

const ROUTES = ["Oral", "IV", "IM", "SC", "Topical", "Inhaled", "Sublingual", "Rectal", "Nasal"];
const FREQ_OPTIONS = ["Once daily", "Twice daily", "Three times daily", "Four times daily",
  "Every 6h", "Every 8h", "Every 12h", "As needed (PRN)", "Weekly"];
const DURATION_OPTIONS = ["3 days", "5 days", "7 days", "10 days", "14 days",
  "1 month", "3 months", "6 months", "Long-term / Ongoing"];

// Categorized drug list — drives both the autocomplete and the category headers
const DRUG_CATEGORIES = [
  {
    label: "Antibiotics",
    drugs: ["Amoxicillin","Ampicillin","Flucloxacillin","Co-amoxiclav","Azithromycin","Clarithromycin","Erythromycin","Ciprofloxacin","Levofloxacin","Moxifloxacin","Metronidazole","Doxycycline","Tetracycline","Trimethoprim","Co-trimoxazole","Ceftriaxone","Cefalexin","Cefuroxime","Nitrofurantoin","Rifampicin","Fluconazole"],
  },
  {
    label: "Cardiovascular",
    drugs: ["Lisinopril","Enalapril","Ramipril","Perindopril","Captopril","Losartan","Valsartan","Candesartan","Telmisartan","Irbesartan","Amlodipine","Nifedipine","Verapamil","Diltiazem","Bisoprolol","Metoprolol","Atenolol","Carvedilol","Propranolol","Furosemide","Spironolactone","Hydrochlorothiazide","Indapamide","Warfarin","Clopidogrel","Aspirin","Enoxaparin","Apixaban","Rivaroxaban","Digoxin","Amiodarone","Atorvastatin","Simvastatin","Rosuvastatin","Pravastatin","Isosorbide Mononitrate","Nitroglycerin"],
  },
  {
    label: "Diabetes",
    drugs: ["Metformin","Glibenclamide","Gliclazide","Glipizide","Glimepiride","Insulin Glargine","Insulin Regular","Insulin Lispro","Sitagliptin","Vildagliptin","Empagliflozin","Dapagliflozin","Pioglitazone","Liraglutide"],
  },
  {
    label: "Pain / Anti-inflammatory",
    drugs: ["Paracetamol","Ibuprofen","Diclofenac","Naproxen","Mefenamic Acid","Celecoxib","Meloxicam","Indomethacin","Aspirin","Tramadol","Morphine","Codeine","Prednisolone","Hydrocortisone","Dexamethasone","Methylprednisolone","Allopurinol","Colchicine"],
  },
  {
    label: "GI / Ulcer",
    drugs: ["Omeprazole","Pantoprazole","Lansoprazole","Esomeprazole","Ranitidine","Metoclopramide","Domperidone","Loperamide","Ondansetron","Mesalazine"],
  },
  {
    label: "Respiratory",
    drugs: ["Salbutamol","Formoterol","Salmeterol","Budesonide","Fluticasone","Beclometasone","Ipratropium","Tiotropium","Theophylline","Montelukast"],
  },
  {
    label: "Psychiatry / Neurology",
    drugs: ["Sertraline","Fluoxetine","Paroxetine","Citalopram","Escitalopram","Amitriptyline","Venlafaxine","Mirtazapine","Diazepam","Alprazolam","Clonazepam","Haloperidol","Olanzapine","Risperidone","Quetiapine","Lithium","Phenytoin","Carbamazepine","Valproate","Levetiracetam","Gabapentin","Pregabalin"],
  },
  {
    label: "Hormonal / Other",
    drugs: ["Levothyroxine","Carbimazole","Methotrexate","Azathioprine","Hydroxychloroquine","Folic Acid","Iron Sulphate","Vitamin D","Calcium Carbonate","Bisphosphonate","Alendronate"],
  },
];

// Flat list for simple text search across all drugs
const ALL_DRUGS_FLAT = DRUG_CATEGORIES.flatMap((c) => c.drugs);

let _id = 1;
const uid = () => String(_id++);

function DrugSearchInput({ value, onChange }) {
  const [open, setOpen] = useState(false);
  const inputRef = useRef(null);

  // When there's a query, show flat filtered results;
  // when empty show all categories (up to 5 drugs each as preview)
  const categorized = useMemo(() => {
    const q = value.trim().toLowerCase();
    if (!q) {
      // Show first 5 drugs per category as quick picks
      return DRUG_CATEGORIES.map((c) => ({ label: c.label, drugs: c.drugs.slice(0, 5) }));
    }
    // Filter across all categories, keep category structure
    const results = DRUG_CATEGORIES
      .map((c) => ({ label: c.label, drugs: c.drugs.filter((d) => d.toLowerCase().includes(q)) }))
      .filter((c) => c.drugs.length > 0);
    return results;
  }, [value]);

  const totalCount = categorized.reduce((s, c) => s + c.drugs.length, 0);

  return (
    <div className="relative">
      <input
        ref={inputRef}
        type="text"
        value={value}
        placeholder="Type drug name or disease…"
        autoComplete="off"
        onChange={(e) => { onChange(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
      />
      {open && totalCount > 0 && (
        <div className="absolute z-20 mt-1 w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
          <div className="max-h-72 overflow-y-auto">
            {categorized.map((cat) => (
              <div key={cat.label}>
                {/* Category header */}
                <div className="sticky top-0 bg-slate-50 px-3 py-1.5 border-b border-slate-100">
                  <span className="text-[10px] font-extrabold uppercase tracking-widest text-slate-500">
                    {cat.label}
                  </span>
                </div>
                {/* Drug items */}
                <ul>
                  {cat.drugs.map((d) => (
                    <li
                      key={d}
                      onMouseDown={() => { onChange(d); setOpen(false); }}
                      className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm text-slate-700 hover:bg-blue-50 hover:text-blue-700"
                    >
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-blue-300" />
                      {d}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          {!value.trim() && (
            <div className="border-t border-slate-100 bg-slate-50 px-3 py-1.5">
              <p className="text-[10px] text-slate-500">
                {ALL_DRUGS_FLAT.length} drugs across {DRUG_CATEGORIES.length} categories — type to filter
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ExistingMedsPanel({ medications, isLoading }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-100 px-5 py-3">
        <h3 className="text-sm font-bold text-slate-900">Existing Medications</h3>
        <p className="text-xs text-slate-500">Patient's current ongoing medications</p>
      </div>
      <div className="p-3">
        {isLoading ? (
          <div className="space-y-2">
            {[1,2,3].map((i) => <div key={i} className="h-10 animate-pulse rounded-lg bg-slate-100" />)}
          </div>
        ) : medications.length === 0 ? (
          <p className="py-3 text-center text-xs text-slate-500">No existing medications on record</p>
        ) : (
          <ul className="space-y-1.5">
            {medications.map((m, i) => (
              <li key={i} className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50 px-3 py-2">
                <div className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-amber-400 shrink-0" />
                  <span className="text-sm font-semibold text-slate-800">{m.drugName}</span>
                </div>
                {(m.dose || m.frequency) && (
                  <span className="text-xs text-slate-500">{[m.dose, m.frequency].filter(Boolean).join(" · ")}</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function PrescriptionList({ items, onRemove }) {
  if (items.length === 0) return null;
  return (
    <div className="rounded-2xl border border-emerald-100 bg-emerald-50/50 shadow-sm">
      <div className="border-b border-emerald-100 px-5 py-3 flex items-center justify-between">
        <div>
          <h3 className="text-sm font-bold text-emerald-900">Current Prescription</h3>
          <p className="text-xs text-emerald-700">{items.length} drug{items.length > 1 ? "s" : ""} added</p>
        </div>
      </div>
      <div className="divide-y divide-emerald-100">
        {items.map((item) => (
          <div key={item.id} className="flex items-start justify-between gap-3 px-4 py-3">
            <div className="flex-1">
              <p className="text-sm font-bold text-slate-900">{item.drugName}</p>
              <p className="text-xs text-slate-500">
                {item.dose} · {item.route} · {item.frequency} · {item.duration}
              </p>
            </div>
            <button type="button" onClick={() => onRemove(item.id)}
              className="rounded-lg p-1 text-slate-500 hover:bg-red-50 hover:text-red-500 transition-colors">
              <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

export function Step1_PrescriptionEntry({
  patients, loadingPatients,
  patientId, onPatientChange, selectedPatient,
  existingMeds, loadingMeds,
  prescription, onAddDrug, onRemoveDrug,
  onNext,
}) {
  const [drug, setDrug] = useState("");
  const [dose, setDose] = useState("");
  const [route, setRoute] = useState("Oral");
  const [frequency, setFrequency] = useState("Once daily");
  const [duration, setDuration] = useState("7 days");
  const [notes, setNotes] = useState("");
  const [err, setErr] = useState(null);

  const patientOptions = useMemo(() =>
    patients.map((p) => ({ value: String(p.id), label: `${p.fullName} — ID #${p.id}` })),
  [patients]);

  const handleAdd = () => {
    if (!drug.trim()) { setErr("Drug name is required."); return; }
    if (!dose.trim()) { setErr("Dose is required."); return; }
    setErr(null);
    onAddDrug({ id: uid(), drugName: drug.trim(), dose: dose.trim(), route, frequency, duration, notes: notes.trim() });
    setDrug(""); setDose(""); setNotes("");
  };

  const canProceed = patientId && prescription.length > 0;

  return (
    <div className="space-y-6">
      {/* Patient selector */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h3 className="mb-3 text-sm font-bold text-slate-900 flex items-center gap-2">
          <svg className="h-4 w-4 text-blue-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
          </svg>
          Select Patient
        </h3>
        <select
          aria-label="Patient"
          value={patientId}
          disabled={loadingPatients}
          onChange={(e) => onPatientChange(e.target.value)}
          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
        >
          <option value="">{loadingPatients ? "Loading patients…" : "— Select assigned patient —"}</option>
          {patientOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>

      {selectedPatient && (
        <PatientProfileSnapshot patient={selectedPatient} />
      )}

      {patientId && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">

          {/* LEFT — Existing meds + Prescription list */}
          <div className="space-y-4">
            <ExistingMedsPanel medications={existingMeds} isLoading={loadingMeds} />
            <PrescriptionList items={prescription} onRemove={onRemoveDrug} />
          </div>

          {/* RIGHT — Add new medication form */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm space-y-4">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <svg className="h-4 w-4 text-blue-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
              </svg>
              Add Medication
            </h3>

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">Drug Name *</label>
                <DrugSearchInput value={drug} onChange={setDrug} />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">Dose *</label>
                  <input type="text" value={dose} onChange={(e) => setDose(e.target.value)}
                    placeholder="e.g. 500mg"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100" />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">Route</label>
                  <select value={route} onChange={(e) => setRoute(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100">
                    {ROUTES.map((r) => <option key={r}>{r}</option>)}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">Frequency</label>
                  <select value={frequency} onChange={(e) => setFrequency(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100">
                    {FREQ_OPTIONS.map((f) => <option key={f}>{f}</option>)}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">Duration</label>
                  <select value={duration} onChange={(e) => setDuration(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100">
                    {DURATION_OPTIONS.map((d) => <option key={d}>{d}</option>)}
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">Instructions / Notes</label>
                <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. Take with food, avoid dairy"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100" />
              </div>
            </div>

            {err && <p className="text-xs font-semibold text-red-600">{err}</p>}

            <button type="button" onClick={handleAdd}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 py-2.5 text-sm font-bold text-white shadow-md shadow-blue-200 hover:bg-blue-700 active:scale-[0.98] transition-all">
              <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
              </svg>
              Add to Prescription
            </button>
          </div>
        </div>
      )}

      {/* Next step */}
      <div className="flex justify-end pt-2">
        <button type="button" onClick={onNext} disabled={!canProceed}
          className={[
            "flex items-center gap-2 rounded-xl px-6 py-3 text-sm font-bold shadow-md transition-all",
            canProceed
              ? "bg-blue-600 text-white shadow-blue-200 hover:bg-blue-700 active:scale-[0.98]"
              : "cursor-not-allowed bg-slate-200 text-slate-500",
          ].join(" ")}>
          Run Safety Check
          <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
          </svg>
        </button>
      </div>
    </div>
  );
}
