import { useCallback, useRef, useState } from "react";
import { useAuth } from "../../../features/auth/context/AuthContext";
import { usePatients } from "../../../features/patients/hooks/usePatients";
import {
  deleteLabReport,
  extractLabReport,
  verifyLabReport,
} from "../../../features/labReports/services/labReportsService";
import { exportLabReportPdf } from "../../../features/labReports/utils/exportLabReportPdf";
import { ReceptionistTopNavbar } from "../dashboard/components/ReceptionistTopNavbar";
import { UploadZone } from "./components/UploadZone";
import { UploadQueue } from "./components/UploadQueue";
import { PatientLinker } from "./components/PatientLinker";
import { OcrEngineSummary } from "./components/OcrEngineSummary";
import { OcrConfidenceBar } from "./components/OcrConfidenceBar";
import { ReportMetadataPanel } from "./components/ReportMetadataPanel";
import { ProcessingStatus } from "./components/ProcessingStatus";
import { ExtractedResultsTable } from "./components/ExtractedResultsTable";
import { ResultsSummary } from "./components/ResultsSummary";
import { ActionBar } from "./components/ActionBar";
import { ClinicalOutcomeNotice } from "./components/ClinicalOutcomeNotice";

let _uid = 1;
const uid = () => String(_uid++);

export function ReceptionistOcrPage() {
  const { user, token, logout } = useAuth();
  const { patients, isLoading: patientsLoading } = usePatients();

  const [queueItems, setQueueItems] = useState([]);
  const [selectedIdx, setSelectedIdx] = useState(null);
  const [linkedPatient, setLinkedPatient] = useState(null);
  // item.id -> { reportId, metadata, confidence, rows }
  const [ocrResults, setOcrResults] = useState({});
  const [itemErrors, setItemErrors] = useState({});
  const [editMode, setEditMode] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [isExporting, setIsExporting] = useState(false);
  const [savedSet, setSavedSet] = useState(new Set());
  const processingRef = useRef(false);

  const addFiles = useCallback((files) => {
    const newItems = files.map((file) => ({ id: uid(), file, status: "pending" }));
    setQueueItems((prev) => {
      const updated = [...prev, ...newItems];
      if (selectedIdx === null) setSelectedIdx(prev.length);
      return updated;
    });
  }, [selectedIdx]);

  const removeItem = useCallback((idx) => {
    const item = queueItems[idx];
    const reportId = item ? ocrResults[item.id]?.reportId : null;
    // Discard the unreviewed draft on the server; verified reports stay in the patient's record.
    if (reportId && !savedSet.has(item.id)) {
      deleteLabReport(token, reportId).catch(() => {});
    }
    setQueueItems((prev) => prev.filter((_, i) => i !== idx));
    setSelectedIdx((prev) => {
      if (prev === null) return null;
      if (prev === idx) return null;
      if (prev > idx) return prev - 1;
      return prev;
    });
  }, [queueItems, ocrResults, savedSet, token]);

  const setItemStatus = (itemId, status) =>
    setQueueItems((prev) => prev.map((it) => (it.id === itemId ? { ...it, status } : it)));

  const processSelected = useCallback(async () => {
    if (selectedIdx === null || processingRef.current || !linkedPatient) return;
    const item = queueItems[selectedIdx];
    if (!item || item.status === "processed" || item.status === "processing") return;

    processingRef.current = true;
    setItemStatus(item.id, "processing");
    setItemErrors((prev) => ({ ...prev, [item.id]: null }));

    try {
      const { report } = await extractLabReport(token, { file: item.file, patientId: linkedPatient.id });
      setOcrResults((prev) => ({
        ...prev,
        [item.id]: {
          reportId: report.id,
          metadata: report.metadata,
          confidence: report.confidence,
          engine: report.engine,
          visionModel: report.visionModel,
          fallbackReason: report.fallbackReason,
          crossCheckStatus: report.crossCheckStatus,
          crossCheckReason: report.crossCheckReason,
          rows: report.rows,
        },
      }));
      setItemStatus(item.id, "processed");
    } catch (e) {
      setItemErrors((prev) => ({ ...prev, [item.id]: e?.message || "OCR processing failed" }));
      setItemStatus(item.id, "error");
    } finally {
      processingRef.current = false;
    }
  }, [selectedIdx, queueItems, linkedPatient, token]);

  const updateRows = useCallback((itemId, updater) => {
    setOcrResults((prev) => {
      const result = prev[itemId];
      if (!result) return prev;
      return { ...prev, [itemId]: { ...result, rows: updater(result.rows) } };
    });
  }, []);

  // Editing a value or a unit makes what the scanner read about it (a < or > sign, a catalogue stand-in) stale
  const STALE_AFTER_EDIT = {
    value: { qualifier: null },
    unit: { unitSource: null, printedUnit: "", unitRecognised: true },
  };
  const updateRow = (itemId, rowIdx, field, val) =>
    updateRows(itemId, (rows) =>
      rows.map((r, i) => (i === rowIdx ? { ...r, [field]: val, ...(STALE_AFTER_EDIT[field] ?? {}) } : r)),
    );

  const deleteRow = (itemId, rowIdx) =>
    updateRows(itemId, (rows) => rows.filter((_, i) => i !== rowIdx));

  const addRow = (itemId) =>
    updateRows(itemId, (rows) => [
      ...rows,
      { id: `new-${uid()}`, testName: "", value: "", unit: "", referenceRange: "", status: "unknown", confidence: null },
    ]);

  const handleSave = async () => {
    if (!selectedItem || !selectedResult || !linkedPatient) return;
    const rows = selectedResult.rows.filter((r) => r.testName.trim() || r.value.trim());
    if (rows.some((r) => !r.testName.trim() || !r.value.trim())) {
      setSaveError("Every row needs both a test name and a value. Fill them in or delete the row.");
      return;
    }

    setIsSaving(true);
    setSaveError(null);
    try {
      const { report, clinical } = await verifyLabReport(token, selectedResult.reportId, {
        patientId: linkedPatient.id,
        metadata: selectedResult.metadata,
        rows: rows.map(({ testName, value, unit, referenceRange, confidence, qualifier, source, crossCheck, ocrValue }) => ({
          testName,
          value,
          unit: unit || "",
          referenceRange: referenceRange || "",
          confidence,
          qualifier: qualifier || null,
          source,
          crossCheck,
          ocrValue,
        })),
      });
      // Server re-evaluates flags against the (possibly edited) values and ranges.
      setOcrResults((prev) => ({
        ...prev,
        [selectedItem.id]: { ...prev[selectedItem.id], metadata: report.metadata, rows: report.rows, clinical },
      }));
      setSavedSet((prev) => new Set([...prev, selectedItem.id]));
      setEditMode(false);
    } catch (e) {
      const fieldErrors = e?.data?.errors?.map((err) => err.message).join(", ");
      setSaveError(fieldErrors || e?.message || "Failed to save lab report");
    } finally {
      setIsSaving(false);
    }
  };

  const handleExport = async () => {
    if (!selectedItem || !selectedResult) return;
    setIsExporting(true);
    setSaveError(null);
    try {
      await exportLabReportPdf({
        result: selectedResult,
        patient: linkedPatient,
        sourceFileName: selectedItem.file.name,
        verified: savedSet.has(selectedItem.id),
      });
    } catch (e) {
      setSaveError(`PDF export failed: ${e?.message || "unknown error"}`);
    } finally {
      setIsExporting(false);
    }
  };

  const selectedItem = selectedIdx !== null ? queueItems[selectedIdx] : null;
  const selectedResult = selectedItem ? ocrResults[selectedItem.id] : null;
  const processingStatus = selectedItem?.status || null;
  const isSaved = selectedItem ? savedSet.has(selectedItem.id) : false;

  return (
    <div className="min-h-screen bg-slate-50">
      <ReceptionistTopNavbar user={user} onLogout={logout} />

      <main className="mx-auto w-full max-w-7xl px-4 py-8 md:px-8">
        <div className="mb-7">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-linear-to-br from-blue-600 to-indigo-600 shadow-md shadow-blue-200">
              <svg className="h-5 w-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                  d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
            </div>
            <div>
              <h1 className="text-xl font-extrabold text-slate-900">Report Digitalization & OCR</h1>
              <p className="text-xs text-slate-500">
                Upload scanned lab reports — OCR extracts structured results automatically.
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="flex flex-col gap-5 lg:col-span-1">
            <UploadZone onFiles={addFiles} />
            <UploadQueue
              items={queueItems}
              onRemove={removeItem}
              onSelect={(idx) => {
                setSelectedIdx(idx);
                setSaveError(null);
              }}
              selectedIdx={selectedIdx}
            />
            <PatientLinker
              patients={patients}
              isLoading={patientsLoading}
              linkedPatient={linkedPatient}
              onLink={setLinkedPatient}
            />

            {selectedItem && (
              <>
                {(selectedItem.status === "pending" || selectedItem.status === "error") && (
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                    <p className="text-sm font-semibold text-slate-900">Automatic report reading</p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">
                      The local vision model reads scanned reports first. PaddleOCR is the fallback and can also
                      independently cross-check vision results when enabled by the administrator. Every extracted
                      value must be verified against the original report.
                    </p>
                  </div>
                )}
                {(selectedItem.status === "pending" || selectedItem.status === "error") && (
                  <button
                    type="button"
                    onClick={processSelected}
                    disabled={!linkedPatient}
                    className={[
                      "flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-bold shadow-md transition-all",
                      linkedPatient
                        ? "bg-blue-600 text-white shadow-blue-200 hover:bg-blue-700 active:scale-[0.98]"
                        : "cursor-not-allowed bg-slate-200 text-slate-500",
                    ].join(" ")}
                  >
                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                    </svg>
                    {!linkedPatient
                      ? "Link a patient first"
                      : selectedItem.status === "error"
                        ? "Retry OCR Processing"
                        : "Run OCR Processing"}
                  </button>
                )}

                {selectedResult && (
                  <OcrConfidenceBar confidence={selectedResult.confidence} />
                )}
              </>
            )}
          </div>

          <div className="flex flex-col gap-5 lg:col-span-2">
            {!selectedItem && (
              <div className="flex flex-col items-center justify-center gap-4 rounded-2xl border-2 border-dashed border-slate-200 bg-white py-24 text-center">
                <div className="flex h-16 w-16 items-center justify-center rounded-full bg-slate-100 text-slate-500">
                  <svg className="h-8 w-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
                      d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                  </svg>
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-600">No report selected</p>
                  <p className="mt-1 text-xs text-slate-500">Upload a file and select it from the queue to begin.</p>
                </div>
              </div>
            )}

            {selectedItem && (
              <>
                <ProcessingStatus status={processingStatus} message={itemErrors[selectedItem.id]} />
                {selectedResult && <ReportMetadataPanel metadata={selectedResult.metadata} />}
                {selectedResult && <OcrEngineSummary report={selectedResult} />}

                {selectedResult && (
                  <ExtractedResultsTable
                    rows={selectedResult.rows}
                    editMode={editMode && !isSaved}
                    onUpdate={(rowIdx, field, val) => updateRow(selectedItem.id, rowIdx, field, val)}
                    onDeleteRow={(rowIdx) => deleteRow(selectedItem.id, rowIdx)}
                    onAddRow={() => addRow(selectedItem.id)}
                  />
                )}

                {selectedResult && <ResultsSummary rows={selectedResult.rows} />}

                {selectedResult && (
                  <ActionBar
                    editMode={editMode}
                    onEdit={() => setEditMode((v) => !v)}
                    onExport={handleExport}
                    onSave={handleSave}
                    disabled={!linkedPatient || isSaved}
                    isSaving={isSaving}
                    isExporting={isExporting}
                  />
                )}

                {saveError && (
                  <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
                    {saveError}
                  </div>
                )}

                {isSaved && (
                  <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700">
                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    Saved to {linkedPatient?.fullName}'s record successfully.
                  </div>
                )}

                {isSaved && <ClinicalOutcomeNotice clinical={selectedResult?.clinical} />}
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
