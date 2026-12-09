import "./App.css";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./features/auth/context/AuthContext";
import { LoginPage } from "./pages/auth/LoginPage";
import { SystemAdminDashboard } from "./pages/dashboards/SystemAdminDashboard";
import { DoctorDashboardPage } from "./pages/doctor/dashboard/DoctorDashboardPage";
import { ReceptionistDashboardPage } from "./pages/receptionist/dashboard/ReceptionistDashboardPage";
import { NurseWorkstationPage } from "./pages/nurse/NurseWorkstationPage";
import { DoctorAssignedPatientsPage } from "./pages/doctor/patients/DoctorAssignedPatientsPage";
import { DoctorClinicalSupportPage } from "./pages/doctor/clinicalSupport/DoctorClinicalSupportPage";
import { DoctorMedicationSafetyPage } from "./pages/doctor/medicationSafety/DoctorMedicationSafetyPage";
import { DoctorXrayPage } from "./pages/doctor/xrayAnalysis/DoctorXrayPage";
import DoctorPredictiveAnalyticsPage from "./pages/doctor/predictiveAnalytics/DoctorPredictiveAnalyticsPage";
import { DoctorAccountSettingsPage } from "./pages/doctor/account/DoctorAccountSettingsPage";
import { DoctorPatientProfilePage } from "./pages/doctor/patientProfile/DoctorPatientProfilePage";
import { AdminCreateUserPage } from "./pages/admin/users/AdminCreateUserPage";
import { AdminEditUserPage } from "./pages/admin/users/AdminEditUserPage";
import { AdminDeleteUserPage } from "./pages/admin/users/AdminDeleteUserPage";
import { ReceptionistCreatePatientPage } from "./pages/receptionist/patients/ReceptionistCreatePatientPage";
import { ReceptionistAssignPatientPage } from "./pages/receptionist/patients/ReceptionistAssignPatientPage";
import { ReceptionistDeletePatientPage } from "./pages/receptionist/patients/ReceptionistDeletePatientPage";
import { ReceptionistEditPatientSearchPage } from "./pages/receptionist/patients/ReceptionistEditPatientSearchPage";
import { ReceptionistEditPatientPage } from "./pages/receptionist/patients/ReceptionistEditPatientPage";
import { ReceptionistOcrPage } from "./pages/receptionist/reportDigitalization/ReceptionistOcrPage";
import { AdminAuditLogPage } from "./pages/admin/audit/AdminAuditLogPage";
import { AdminPredictiveSettingsPage } from "./pages/admin/predictiveSettings/AdminPredictiveSettingsPage";
import { AdminClinicOverviewPage } from "./pages/admin/predictiveOverview/AdminClinicOverviewPage";
import { DoctorDiseaseRadarPage } from "./pages/doctor/diseaseRadar/DoctorDiseaseRadarPage";
import { ResearchDatasetPage } from "./pages/research/ResearchDatasetPage";
import { DemoPatientsPage } from "./pages/demo/DemoPatientsPage";
import { DoctorAlertsPage } from "./pages/doctor/alerts/DoctorAlertsPage";
import { DoctorCalculatorsPage } from "./pages/doctor/decisionSupport/DoctorCalculatorsPage";
import { DoctorGuidelinesPage } from "./pages/doctor/decisionSupport/DoctorGuidelinesPage";
import { DoctorLiteraturePage } from "./pages/doctor/literature/DoctorLiteraturePage";
import { DoctorInterviewPage } from "./pages/doctor/interview/DoctorInterviewPage";
import { RequireAuth } from "./routes/RequireAuth";
import { RoleGate } from "./routes/RoleGate";
import { VoiceProvider } from "./features/voice/context/VoiceProvider";

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <VoiceProvider>
        <Routes>
          <Route path="/" element={<Navigate to="/login" replace />} />
          <Route path="/login" element={<LoginPage />} />

          <Route element={<RequireAuth />}>
            <Route
              path="/admin/users/create"
              element={
                <RoleGate allow={["SYSTEM_ADMIN"]}>
                  <AdminCreateUserPage />
                </RoleGate>
              }
            />
            <Route
              path="/admin/users/edit"
              element={
                <RoleGate allow={["SYSTEM_ADMIN"]}>
                  <AdminEditUserPage />
                </RoleGate>
              }
            />
            <Route
              path="/admin/users/delete"
              element={
                <RoleGate allow={["SYSTEM_ADMIN"]}>
                  <AdminDeleteUserPage />
                </RoleGate>
              }
            />
            <Route
              path="/admin/predictive-settings"
              element={
                <RoleGate allow={["SYSTEM_ADMIN"]}>
                  <AdminPredictiveSettingsPage />
                </RoleGate>
              }
            />
            <Route
              path="/admin/predictive-overview"
              element={
                <RoleGate allow={["SYSTEM_ADMIN"]}>
                  <AdminClinicOverviewPage />
                </RoleGate>
              }
            />

            <Route
              path="/receptionist/patients/create"
              element={
                <RoleGate allow={["RECEPTIONIST"]}>
                  <ReceptionistCreatePatientPage />
                </RoleGate>
              }
            />
            <Route
              path="/receptionist/patients/assign"
              element={
                <RoleGate allow={["RECEPTIONIST"]}>
                  <ReceptionistAssignPatientPage />
                </RoleGate>
              }
            />
            <Route
              path="/receptionist/patients/delete"
              element={
                <RoleGate allow={["RECEPTIONIST"]}>
                  <ReceptionistDeletePatientPage />
                </RoleGate>
              }
            />
            <Route
              path="/receptionist/patients/edit/search"
              element={
                <RoleGate allow={["RECEPTIONIST"]}>
                  <ReceptionistEditPatientSearchPage />
                </RoleGate>
              }
            />
            <Route
              path="/receptionist/patients/edit"
              element={
                <RoleGate allow={["RECEPTIONIST"]}>
                  <ReceptionistEditPatientPage />
                </RoleGate>
              }
            />

            <Route
              path="/doctor/xray-analysis"
              element={
                <RoleGate allow={["DOCTOR"]}>
                  <DoctorXrayPage />
                </RoleGate>
              }
            />
            <Route
              path="/doctor/predictive-analytics"
              element={
                <RoleGate allow={["DOCTOR"]}>
                  <DoctorPredictiveAnalyticsPage />
                </RoleGate>
              }
            />
            <Route
              path="/doctor/calculators"
              element={
                <RoleGate allow={["DOCTOR"]}>
                  <DoctorCalculatorsPage />
                </RoleGate>
              }
            />
            <Route
              path="/doctor/guidelines"
              element={
                <RoleGate allow={["DOCTOR"]}>
                  <DoctorGuidelinesPage />
                </RoleGate>
              }
            />
            <Route
              path="/doctor/interview"
              element={
                <RoleGate allow={["DOCTOR"]}>
                  <DoctorInterviewPage />
                </RoleGate>
              }
            />
            <Route
              path="/doctor/literature"
              element={
                <RoleGate allow={["DOCTOR"]}>
                  <DoctorLiteraturePage />
                </RoleGate>
              }
            />
            <Route
              path="/doctor/disease-radar"
              element={
                <RoleGate allow={["DOCTOR"]}>
                  <DoctorDiseaseRadarPage />
                </RoleGate>
              }
            />
            <Route
              path="/doctor/alerts"
              element={
                <RoleGate allow={["DOCTOR"]}>
                  <DoctorAlertsPage />
                </RoleGate>
              }
            />
            <Route
              path="/doctor/account"
              element={
                <RoleGate allow={["DOCTOR"]}>
                  <DoctorAccountSettingsPage />
                </RoleGate>
              }
            />
            <Route
              path="/doctor/patient-profile"
              element={
                <RoleGate allow={["DOCTOR"]}>
                  <DoctorPatientProfilePage />
                </RoleGate>
              }
            />

            <Route
              path="/receptionist/ocr"
              element={
                <RoleGate allow={["RECEPTIONIST"]}>
                  <ReceptionistOcrPage />
                </RoleGate>
              }
            />

            <Route
              path="/admin/audit-log"
              element={
                <RoleGate allow={["SYSTEM_ADMIN", "LAB_ADMIN"]}>
                  <AdminAuditLogPage />
                </RoleGate>
              }
            />
            <Route
              path="/research/dataset"
              element={
                <RoleGate allow={["RESEARCHER"]}>
                  <ResearchDatasetPage />
                </RoleGate>
              }
            />
            <Route
              path="/demo/patients"
              element={
                <RoleGate allow={["STUDENT"]}>
                  <DemoPatientsPage />
                </RoleGate>
              }
            />

            <Route
              path="/dashboard/admin"
              element={
                <RoleGate allow={["SYSTEM_ADMIN"]}>
                  <SystemAdminDashboard />
                </RoleGate>
              }
            />
            <Route
              path="/dashboard/nurse"
              element={
                <RoleGate allow={["NURSE"]}>
                  <NurseWorkstationPage />
                </RoleGate>
              }
            />
            <Route
              path="/dashboard/doctor"
              element={
                <RoleGate allow={["DOCTOR"]}>
                  <DoctorDashboardPage />
                </RoleGate>
              }
            />
            <Route
              path="/doctor/patients/assigned"
              element={
                <RoleGate allow={["DOCTOR"]}>
                  <DoctorAssignedPatientsPage />
                </RoleGate>
              }
            />
            <Route
              path="/doctor/clinical-support"
              element={
                <RoleGate allow={["DOCTOR"]}>
                  <DoctorClinicalSupportPage />
                </RoleGate>
              }
            />
            <Route
              path="/doctor/medication-safety"
              element={
                <RoleGate allow={["DOCTOR"]}>
                  <DoctorMedicationSafetyPage />
                </RoleGate>
              }
            />
            <Route
              path="/dashboard/receptionist"
              element={
                <RoleGate allow={["RECEPTIONIST"]}>
                  <ReceptionistDashboardPage />
                </RoleGate>
              }
            />
          </Route>

          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
        </VoiceProvider>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
