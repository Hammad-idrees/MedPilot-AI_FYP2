import { useState } from "react";
import { Alert } from "../../components/ui/Alert";
import { useAuth } from "../../features/auth/context/AuthContext";
import { HeadResult } from "../../features/neuralRisk/components/HeadResult";
import { useNeuralRisk } from "../../features/neuralRisk/hooks/useNeuralRisk";
import { FIELDS, HEADS, buildBody, describeError, emptyForm, featureLabel, validateForm } from "../../features/neuralRisk/utils/neuralRisk";
import { AppShell } from "../../layouts/AppShell";
import { DoctorTopNavbar } from "../doctor/dashboard/components/DoctorTopNavbar";

const fieldClass =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100";

function Body() {
  const [form, setForm] = useState(emptyForm);
  const [touched, setTouched] = useState(false);
  const { loading, result, error, run } = useNeuralRisk();
  const errors = validateForm(form);
  const hasErrors = Object.keys(errors).length > 0;
  const set = (name) => (e) => setForm((f) => ({ ...f, [name]: e.target.value }));

  const onSubmit = (event) => {
    event.preventDefault();
    setTouched(true);
    if (hasErrors || loading) return;
    run(buildBody(form));
  };

  const failure = error ? describeError(error) : null;
  const imputedAll = result ? [...new Set(HEADS.flatMap((h) => result.heads[h.key].inputsImputed))] : [];

  return (
    <div className="mx-auto w-full max-w-4xl space-y-5 px-4 py-7 md:px-8">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Neural risk screen (research model)</h1>
        <p className="mt-1 text-sm text-slate-500">
          Enter any measurements you have. Blank ones are filled with the typical value of the training data.
        </p>
      </div>

      <Alert tone="warning" title="Research model, not a forecast">
        This model scores how much a set of measurements resembles people who currently have diabetes, heart disease or chronic
        kidney disease (trained on US adults, 2011–2014). It does not predict who will develop disease, is not a diagnosis, and has
        no prospective or external validation. Do not use it alone for decisions.
      </Alert>
      <p className="text-xs text-slate-500">Only the numbers typed here are sent. No name, record number or date of birth is sent or needed.</p>

      <form onSubmit={onSubmit} aria-label="Measurements" className="space-y-4" noValidate>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="space-y-1">
            <span className="text-[12px] font-medium text-slate-600">Sex</span>
            <select className={fieldClass} value={form.sex} onChange={set("sex")}>
              <option value="">Not given</option>
              <option value="MALE">Male</option>
              <option value="FEMALE">Female</option>
            </select>
          </label>
          {FIELDS.map((f) => (
            <label key={f.name} className="space-y-1">
              <span className="text-[12px] font-medium text-slate-600">
                {f.label} ({f.unit})
              </span>
              <input
                className={fieldClass}
                type="number"
                inputMode="decimal"
                step="any"
                value={form[f.name]}
                onChange={set(f.name)}
                aria-invalid={errors[f.name] ? "true" : undefined}
              />
              {touched && errors[f.name] ? <span className="block text-[11px] text-red-600">{errors[f.name]}</span> : null}
            </label>
          ))}
        </div>
        <div className="flex gap-3">
          <button
            type="submit"
            disabled={loading}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? "Scoring…" : "Run model"}
          </button>
          <button
            type="button"
            onClick={() => {
              setForm(emptyForm());
              setTouched(false);
            }}
            className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50"
          >
            Clear
          </button>
        </div>
      </form>

      {failure ? (
        <Alert tone="error" title={failure.title}>
          {failure.message}
        </Alert>
      ) : null}

      {result ? (
        <section aria-label="Model results" className="space-y-3">
          <div className="grid gap-3 md:grid-cols-3">
            {HEADS.map((h) => (
              <HeadResult key={h.key} label={h.label} head={result.heads[h.key]} />
            ))}
          </div>
          {imputedAll.length ? (
            <Alert tone="info" title="Some inputs were imputed">
              These were not entered, so the training-data typical value was used: {imputedAll.map(featureLabel).join(", ")}. Scores
              that rely on imputed values are less informative. Each card lists what that disease score actually read.
            </Alert>
          ) : (
            <Alert tone="info" title="No inputs were imputed">
              Every measurement the three scores can read was entered.
            </Alert>
          )}
          {result.statement ? <p className="text-xs text-slate-600">{result.statement}</p> : null}
        </section>
      ) : null}
    </div>
  );
}

export function NeuralRiskPage() {
  const { user, logout } = useAuth();
  if (user?.role === "NURSE") {
    return (
      <AppShell>
        <Body />
      </AppShell>
    );
  }
  return (
    <div className="min-h-screen bg-slate-50">
      <DoctorTopNavbar user={user} onLogout={logout} />
      <main>
        <Body />
      </main>
    </div>
  );
}
