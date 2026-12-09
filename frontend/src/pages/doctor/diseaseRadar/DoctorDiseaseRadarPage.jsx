import { useState } from "react";
import { Link } from "react-router-dom";
import { Bot, Clock, MapPin, Radar, RefreshCw } from "lucide-react";
import { Alert } from "../../../components/ui/Alert";
import { useAuth } from "../../../features/auth/context/AuthContext";
import { useOutbreakCities, useOutbreakHistory, useOutbreakRadar } from "../../../features/clinicalSupport/hooks/useOutbreakRadar";
import { DoctorTopNavbar } from "../dashboard/components/DoctorTopNavbar";
import { DiseaseLevels, HowItWorks, SourcesChecked, SummaryTiles, TrendSection } from "./components/RadarSections";

const fmtDateTime = (iso) =>
  iso ? new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : null;

// The disease radar for doctors: what is spreading in each city, and every source behind it (what was searched,
// opened and found). WHO, weather and MedPilot's own cases refresh by themselves once a day; "Refresh now" also runs
// the Claude search (NIH Pakistan's weekly report and local news), which is paid, so the server allows it once per
// city every 12 hours.
export function DoctorDiseaseRadarPage() {
  const { user, logout } = useAuth();
  const cities = useOutbreakCities();
  const [choice, setChoice] = useState("");
  const city = choice || cities.defaultCity;
  const { radar, isLoading, refreshing, error, refresh } = useOutbreakRadar(cities.enabled ? city : "");
  const claudeRun = radar?.claudeRun;
  const { history } = useOutbreakHistory(cities.enabled ? city : "", radar?.updatedAt);

  return (
    <div className="min-h-screen bg-(--bg)">
      <DoctorTopNavbar user={user} onLogout={logout} />
      <main className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 md:px-8 md:py-8">
        <header className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-5 bg-linear-to-r from-blue-50 via-white to-white p-6">
            <div className="max-w-2xl">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-blue-600">
                <Radar size={13} aria-hidden="true" /> Diagnosis support
              </p>
              <h1 className="mt-1 text-2xl font-bold text-slate-900">Disease radar</h1>
              <p className="mt-1.5 text-sm text-slate-600">
                What is spreading in a city right now, from WHO alerts, NIH Pakistan&apos;s weekly report and trusted news (searched by Claude), the weather and
                MedPilot&apos;s own diagnoses. When you{" "}
                <Link to="/doctor/clinical-support" className="font-semibold text-blue-700 hover:underline">
                  run a diagnosis
                </Link>
                , HIGH and MEDIUM levels raise the matching diseases a little.
              </p>
            </div>

            <div className="w-full space-y-2 sm:w-72">
              <label className="block">
                <span className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-600">
                  <MapPin size={12} aria-hidden="true" /> City
                </span>
                <select
                  value={city}
                  onChange={(e) => setChoice(e.target.value)}
                  disabled={!cities.enabled}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                >
                  {cities.cities.map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.name} ({c.province})
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                onClick={() => refresh({ claude: false })}
                disabled={Boolean(refreshing) || !cities.enabled}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                <RefreshCw size={15} className={refreshing === "free" ? "animate-spin" : ""} aria-hidden="true" />
                {refreshing === "free" ? "Checking free sources…" : "Refresh free sources"}
              </button>
              <button
                type="button"
                onClick={() => refresh({ claude: true })}
                disabled={Boolean(refreshing) || !cities.enabled}
                title="Also runs the Claude web search for the NIH report and local news: paid (about $0.10-0.30), at most once per city every 12 hours."
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-violet-200 bg-violet-50 px-4 py-2 text-sm font-semibold text-violet-800 hover:bg-violet-100 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Bot size={15} className={refreshing === "claude" ? "animate-pulse" : ""} aria-hidden="true" />
                {refreshing === "claude" ? "Searching NIH and news (up to a minute)…" : "Refresh + Claude search (paid)"}
              </button>
              <p className="flex items-center gap-1 text-[11px] text-slate-500">
                <Clock size={11} aria-hidden="true" />
                {radar?.updatedAt ? `Last update ${fmtDateTime(radar.updatedAt)}` : "No data yet for this city"}
                {radar?.stale ? " · older than 3 days, not used" : ""}
              </p>
            </div>
          </div>

          <div className="border-t border-slate-100 px-6 py-2.5 text-xs text-slate-500">
            {claudeRun ? (
              <span className={claudeRun.allowed || claudeRun.freeOnly ? "font-medium text-emerald-700" : ""}>
                {claudeRun.allowed
                  ? "Claude searched the NIH report and local news just now; all other sources were refreshed too."
                  : `${claudeRun.reason}.${claudeRun.nextAllowed ? ` Claude can search again after ${fmtDateTime(claudeRun.nextAllowed)}.` : ""}`}
              </span>
            ) : (
              "WHO, weather, air quality and our own cases refresh automatically once a day. The Claude search (paid) runs only when you press \"Refresh + Claude search\", at most once per city every 12 hours."
            )}
          </div>
        </header>

        {cities.loaded && !cities.enabled ? (
          <Alert tone="info" title="The disease radar is switched off">
            The administrator can turn it on with OUTBREAK_RADAR=1.
          </Alert>
        ) : null}

        {error ? (
          <Alert tone="error" title="Could not load the radar">
            {error.message || "Request failed"}
          </Alert>
        ) : isLoading && !radar ? (
          <p className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">Loading the radar…</p>
        ) : radar ? (
          <>
            <SummaryTiles radar={radar} />
            <DiseaseLevels radar={radar} />
            <TrendSection history={history} />
            <SourcesChecked radar={radar} />
            <HowItWorks />
          </>
        ) : null}
      </main>
    </div>
  );
}
