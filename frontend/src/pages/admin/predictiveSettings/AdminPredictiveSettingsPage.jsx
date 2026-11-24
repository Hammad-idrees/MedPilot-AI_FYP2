import { AppShell } from "../../../layouts/AppShell";
import { Alert } from "../../../components/ui/Alert";
import { usePerformance, useRecalibration, useRiskSettings } from "../../../features/predictive/hooks/useRiskSettings";
import { SettingsForm } from "./components/SettingsForm";
import { SettingsHistory } from "./components/SettingsHistory";
import { CalibrationSection } from "./components/CalibrationSection";

function Section({ title, intro, children }) {
  return (
    <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-base font-extrabold text-slate-900">{title}</h2>
      {intro && <p className="max-w-3xl text-sm text-slate-500">{intro}</p>}
      {children}
    </section>
  );
}

export function AdminPredictiveSettingsPage() {
  const { settings, history, save, ...saveState } = useRiskSettings();
  const performance = usePerformance();
  const recalibration = useRecalibration();

  return (
    <AppShell>
      <div className="space-y-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-blue-600">Predictive analytics</div>
          <h1 className="mt-1 text-xl font-bold text-slate-900">Predictive settings</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-500">
            Set where this clinic&apos;s model-score bands and care-gap intervals sit, and check the models against what later happened to patients here. Every value has hard limits,
            every change needs a reason and is kept in the history.
          </p>
        </div>

        <Section title="Bands and intervals">
          {settings.error && <Alert tone="error">{settings.error}</Alert>}
          {settings.isLoading && <p className="text-sm text-slate-500">Loading…</p>}
          {/* keyed by version so the form restarts from the saved values after each save */}
          {settings.data && <SettingsForm key={settings.data.version} settings={settings.data} save={save} {...saveState} />}
        </Section>

        <Section title="Change history" intro="Who changed what, when and why. The oldest values are the shipped defaults.">
          {history.error && <Alert tone="error">{history.error}</Alert>}
          {history.data && <SettingsHistory history={history.data.history} />}
        </Section>

        <Section
          title="Local calibration"
          intro="How the models are doing on this clinic's own patients, using later lab results as the outcome, and whether an adjustment can be fitted from them."
        >
          <CalibrationSection performance={performance} recalibration={recalibration} />
        </Section>
      </div>
    </AppShell>
  );
}
