import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../auth/context/AuthContext";
import { fetchTriage } from "../../predictive/services/predictiveService";
import { VoiceWidget } from "../components/VoiceWidget";
import { useChatVoiceAgent } from "../hooks/useChatVoiceAgent";
import { useVoiceAgent } from "../hooks/useVoiceAgent";
import { fetchVoiceConfig } from "../services/voiceService";
import { runTool } from "../tools/registry";
import { VoiceContext } from "./voiceContext";

function DoctorVoice({ token, children }) {
  const navigate = useNavigate();
  const [patient, setPatient] = useState(null); // { id, name }: every patient tool acts on this one
  const [view, setView] = useState(null); // the latest result or confirmation card
  const [priority, setPriority] = useState([]);
  // tool calls arrive between renders, so they read the latest values from refs
  const patientRef = useRef(null);
  const priorityRef = useRef([]);
  const interviewRef = useRef(null); // the guided interview in progress (tools/interview.js)

  const selectPatient = useCallback((next) => {
    if (patientRef.current?.id === next?.id) return;
    patientRef.current = next;
    setPatient(next);
    setView(null); // a card prepared for one patient is never left open for another
  }, []);

  const keepPriority = useCallback((list) => {
    priorityRef.current = list;
    setPriority(list);
  }, []);

  const openPatient = useCallback(
    (next) => {
      selectPatient(next);
      navigate("/doctor/patient-profile", { state: { patientId: next.id } });
    },
    [navigate, selectPatient],
  );

  // "Use in diagnosis" on the interview summary: the same hand-over the Interview page makes.
  const useInterviewInDiagnosis = useCallback(
    (summary) =>
      navigate("/doctor/clinical-support", {
        state: { interview: { chiefComplaint: summary.chiefComplaint, symptomsText: summary.symptomsText, additionalNotes: summary.notes } },
      }),
    [navigate],
  );

  const callTool = useCallback(
    (name, args) =>
      runTool(name, args, {
        token,
        show: setView,
        getPatient: () => patientRef.current,
        getPriority: () => priorityRef.current,
        setPriority: keepPriority,
        openPatient,
        interview: interviewRef,
      }),
    [token, keepPriority, openPatient],
  );

  // The server says which model runs the assistant. Both hooks stay idle until the doctor starts a session.
  const [provider, setProvider] = useState(null);
  useEffect(() => {
    let cancelled = false;
    fetchVoiceConfig(token)
      .then((config) => !cancelled && setProvider(config?.provider === "gemini" ? "gemini" : "chat"))
      .catch(() => !cancelled && setProvider("chat"));
    return () => {
      cancelled = true;
    };
  }, [token]);
  const gemini = useVoiceAgent({ token, onToolCall: callTool });
  const chat = useChatVoiceAgent({ token, onToolCall: callTool });
  const agent = provider === "chat" ? chat : gemini;

  // The dashboard button fills the list on the dashboard only: it does not also open the floating voice card over it.
  const loadPriority = useCallback(async () => {
    try {
      const data = await fetchTriage(token);
      const top = (data.patients || []).slice(0, 3);
      keepPriority(top);
      return top.length ? {} : { message: "No assigned adult patients were found." };
    } catch (error) {
      return { error: error?.message || "Could not load the priority list" };
    }
  }, [token, keepPriority]);

  const value = useMemo(
    () => ({ priority, selectPatient, openPatient, loadPriority, callTool }),
    [priority, selectPatient, openPatient, loadPriority, callTool],
  );

  return (
    <VoiceContext.Provider value={value}>
      {children}
      <VoiceWidget
        agent={agent}
        token={token}
        patient={patient}
        view={view}
        onView={setView}
        onClearPatient={() => selectPatient(null)}
        onOpenPatient={openPatient}
        onUseInterview={useInterviewInDiagnosis}
      />
    </VoiceContext.Provider>
  );
}

export function VoiceProvider({ children }) {
  const { token, user } = useAuth();
  if (!token || user?.role !== "DOCTOR") return children;
  // keyed by user, so nothing from one doctor's session is kept for the next
  return (
    <DoctorVoice key={user.id} token={token}>
      {children}
    </DoctorVoice>
  );
}
