import { Link } from "react-router-dom";
import { Activity, CheckCircle2, ChevronDown, Circle, IdCard, MapPin, MessageSquareText, NotebookPen, Siren, UserRound } from "lucide-react";
import { Button } from "../../../../components/ui/Button";
import { Input } from "../../../../components/ui/Input";
import { Select } from "../../../../components/ui/Select";
import { DANGER_SIGNS } from "./dangerSigns";
import { LabReportPicker } from "./LabReportPicker";
import { LocalActivityPanel } from "./OutbreakRadar";
import { PatientSummaryCard } from "./PatientSummaryCard";
import { SectionLabel } from "./SectionLabel";

function SymptomChips({ text }) {
  const chips = text
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!chips.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {chips.map((s, i) => (
        <span
          key={`${s}-${i}`}
          className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-medium text-blue-700 ring-1 ring-blue-100"
        >
          {s}
        </span>
      ))}
    </div>
  );
}

function Spinner() {
  return (
    <svg className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24" aria-hidden="true">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
    </svg>
  );
}

// Step 1 of the page: everything the AI is given, laid out full width so the report below has the whole page.
export function PatientPresentationForm({
  patientOptions,
  patientId,
  selectedPatient,
  onPatientChange,
  age,
  setAge,
  gender,
  setGender,
  chiefComplaint,
  setChiefComplaint,
  symptomsText,
  setSymptomsText,
  vitals,
  setVitals,
  additionalNotes,
  setAdditionalNotes,
  daysOfIllness = "",
  setDaysOfIllness = () => {},
  dangerSigns = [],
  setDangerSigns = () => {},
  labReports,
  selectedLabReportIds,
  setSelectedLabReportIds,
  onSubmit,
  canRun,
  running,
  city = "",
  setCity = () => {},
  cityOptions = [],
  radar = null,
}) {
  const symptomCount = symptomsText.split(",").map((x) => x.trim()).filter(Boolean).length;
  const checklist = [
    { label: "Patient", ok: Boolean(patientId) },
    { label: "Age & sex", ok: Boolean(age && gender) },
    { label: "Chief complaint", ok: Boolean(chiefComplaint.trim()) },
    { label: "Symptoms", ok: symptomCount > 0 },
  ];
  const severityCount = dangerSigns.length + (daysOfIllness !== "" ? 1 : 0);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white shadow-sm" aria-labelledby="case-details-heading">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-6 py-4">
        <div className="flex items-center gap-3">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-bold text-white">1</span>
          <div>
            <h2 id="case-details-heading" className="text-base font-semibold text-slate-900">
              Case details
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">Fill in the required fields (*) and run the diagnosis.</p>
          </div>
        </div>
        <Link
          to="/doctor/interview"
          className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-100"
        >
          <MessageSquareText size={14} aria-hidden="true" />
          Take a guided history instead
        </Link>
      </header>

      <form onSubmit={onSubmit}>
        <div className="grid gap-0 lg:grid-cols-12">
          {/* Left: who the patient is and where they are seen */}
          <div className="space-y-5 border-b border-slate-100 bg-slate-50/60 px-6 py-5 lg:col-span-4 lg:border-b-0 lg:border-r">
            <div>
              <SectionLabel icon={UserRound}>Patient</SectionLabel>
              <Select
                label="Assigned patient"
                value={patientId}
                onChange={(e) => onPatientChange(e.target.value)}
                options={patientOptions}
                placeholder={patientOptions.length ? "Select patient" : "No assigned patients"}
                required
              />
              {selectedPatient ? (
                <div className="mt-3">
                  <PatientSummaryCard patient={selectedPatient} age={age} />
                </div>
              ) : null}
            </div>

            <div>
              <SectionLabel icon={IdCard}>Demographics (auto-filled)</SectionLabel>
              <div className="grid grid-cols-2 gap-3">
                <Input label="Age (years)" value={age} onChange={(e) => setAge(e.target.value)} type="number" min="0" max="130" required />
                <Input label="Biological sex" value={gender} onChange={(e) => setGender(e.target.value)} required />
              </div>
            </div>

            {cityOptions.length ? (
              <div>
                <SectionLabel icon={MapPin}>Location</SectionLabel>
                <div className="space-y-2">
                  <Select label="City where the patient is seen" value={city} onChange={(e) => setCity(e.target.value)} options={cityOptions} />
                  <p className="-mt-1 text-[11px] text-slate-400">Used to factor in diseases spreading locally right now.</p>
                  <LocalActivityPanel
                    radar={radar?.radar}
                    isLoading={radar?.isLoading}
                    error={radar?.error}
                    onRefresh={radar?.refresh ? () => radar.refresh({ claude: false }) : undefined}
                    refreshing={radar?.refreshing}
                  />
                </div>
              </div>
            ) : null}
          </div>

          {/* Right: what the patient presents with */}
          <div className="space-y-6 px-6 py-5 lg:col-span-8">
            <div>
              <SectionLabel icon={Activity}>Presentation</SectionLabel>
              <div className="space-y-4">
                <Input
                  label="Chief complaint"
                  value={chiefComplaint}
                  onChange={(e) => setChiefComplaint(e.target.value)}
                  placeholder="e.g. Fever with productive cough for 3 days"
                  required
                />
                <div>
                  <Input
                    label="Symptoms (comma separated)"
                    value={symptomsText}
                    onChange={(e) => setSymptomsText(e.target.value)}
                    placeholder="e.g. high fever, joint pain, no cough, ulti"
                    required
                  />
                  <p className="mt-1 text-[11px] text-slate-400">
                    Plain words in English or Roman Urdu; write &quot;no cough&quot; for an absent symptom. The report shows what the model understood.
                  </p>
                  <div className="mt-2">
                    <SymptomChips text={symptomsText} />
                  </div>
                </div>
                <Input
                  label="Vitals"
                  value={vitals}
                  onChange={(e) => setVitals(e.target.value)}
                  placeholder="e.g. Temp 38.5°C, HR 102, BP 118/76, SpO2 96%"
                />
              </div>
            </div>

            <div>
              <SectionLabel icon={NotebookPen}>Additional context</SectionLabel>
              <label htmlFor="additional-notes" className="mb-1 block text-sm font-medium text-slate-700">
                Exam findings / risk factors
              </label>
              <textarea
                id="additional-notes"
                value={additionalNotes}
                onChange={(e) => setAdditionalNotes(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition focus:ring-2 focus:ring-blue-500"
                rows={3}
                placeholder="Papilloedema on fundoscopy, 2-week history of progressive headache, no fever..."
              />
              <p className="mt-1 text-[11px] text-slate-400">
                Not used by the statistical model. Sent to the AI as written only if you add an AI explanation: do not type the
                patient&apos;s name, CNIC or phone number.
              </p>
            </div>

            <LabReportPicker
              patientId={patientId}
              reports={labReports.reports}
              isLoading={labReports.isLoading}
              error={labReports.error}
              selectedIds={selectedLabReportIds}
              onChange={setSelectedLabReportIds}
            />

            <details className="group rounded-xl border border-slate-200" open={severityCount > 0 || undefined}>
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3">
                <span className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-rose-50 text-rose-600">
                    <Siren size={15} aria-hidden="true" />
                  </span>
                  Severity details (optional)
                  {severityCount ? (
                    <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700">{severityCount} entered</span>
                  ) : null}
                </span>
                <ChevronDown size={16} className="text-slate-400 transition group-open:rotate-180" aria-hidden="true" />
              </summary>
              <div className="border-t border-slate-100 px-4 py-4">
                <p className="mb-3 text-xs text-slate-500">
                  Used to grade how severe each diagnosis is (for example dengue warning signs, severe malaria, CURB-65). They do not change the probabilities.
                </p>
                <div className="grid gap-4 md:grid-cols-[10rem_1fr]">
                  <Input
                    label="Days of illness"
                    type="number"
                    min="0"
                    max="365"
                    value={daysOfIllness}
                    onChange={(e) => setDaysOfIllness(e.target.value)}
                    placeholder="e.g. 4"
                  />
                  <fieldset>
                    <legend className="mb-1 block text-sm font-medium text-slate-700">Danger signs present</legend>
                    <div className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
                      {DANGER_SIGNS.map((d) => (
                        <label key={d.id} className="flex items-start gap-2 text-sm text-slate-700">
                          <input
                            type="checkbox"
                            className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                            checked={dangerSigns.includes(d.id)}
                            onChange={() => setDangerSigns(dangerSigns.includes(d.id) ? dangerSigns.filter((x) => x !== d.id) : [...dangerSigns, d.id])}
                          />
                          <span>{d.label}</span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                </div>
              </div>
            </details>
          </div>
        </div>

        <footer className="sticky bottom-0 z-10 flex flex-col gap-3 border-t border-slate-200 bg-white/95 px-6 py-3.5 backdrop-blur sm:flex-row sm:items-center sm:justify-between">
          <ul className="flex flex-wrap items-center gap-x-4 gap-y-1" aria-label="Required before running">
            {checklist.map((c) => (
              <li key={c.label} className={`flex items-center gap-1.5 text-xs font-medium ${c.ok ? "text-emerald-700" : "text-slate-400"}`}>
                {c.ok ? <CheckCircle2 size={14} aria-hidden="true" /> : <Circle size={14} aria-hidden="true" />}
                {c.label}
              </li>
            ))}
          </ul>
          <Button type="submit" className="sm:min-w-56" disabled={running || !canRun}>
            {running ? (
              <span className="flex items-center justify-center gap-2">
                <Spinner />
                Running diagnosis…
              </span>
            ) : (
              "Run diagnosis"
            )}
          </Button>
        </footer>
      </form>
      <p className="px-6 pb-4 pt-1 text-[11px] text-slate-400">
        The diagnosis runs on MedPilot&apos;s own statistical model, inside this system. It supports, and never replaces, your clinical judgement.
      </p>
    </section>
  );
}
