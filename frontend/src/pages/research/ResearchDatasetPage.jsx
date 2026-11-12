import { useState } from "react";
import { AppShell } from "../../layouts/AppShell";
import { Alert } from "../../components/ui/Alert";
import { Button } from "../../components/ui/Button";
import { useAuth } from "../../features/auth/context/AuthContext";
import { getResearchDataset } from "../../features/research/services/researchService";

function downloadJson(data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `medpilot-deidentified-${data.generatedAt}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

export function ResearchDatasetPage() {
  const { token } = useAuth();
  const [summary, setSummary] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const fetchAndDownload = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await getResearchDataset(token);
      setSummary({ patientCount: data.patientCount, generatedAt: data.generatedAt, notes: data.notes });
      downloadJson(data);
    } catch (e) {
      setError(e);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AppShell>
      <div className="space-y-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-blue-600">Research</div>
          <h1 className="mt-1 text-xl font-bold text-slate-900">De-identified dataset</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">
            Vitals, lab results and risk assessments for every non-demo patient, with names, contact details, CNIC and
            free text removed. Ages are in 5-year bands and dates are reduced to year and month. Each download is
            recorded in the audit log.
          </p>
          <div className="mt-4">
            <Button onClick={fetchAndDownload} disabled={isLoading}>
              {isLoading ? "Preparing..." : "Download dataset (JSON)"}
            </Button>
          </div>
        </div>

        {error ? <Alert tone="error" title="Export unavailable">{error.message || "Request failed"}</Alert> : null}

        {summary ? (
          <Alert tone="success" title="Dataset downloaded">
            {summary.patientCount} patients, generated {summary.generatedAt}. {summary.notes}
          </Alert>
        ) : null}
      </div>
    </AppShell>
  );
}
