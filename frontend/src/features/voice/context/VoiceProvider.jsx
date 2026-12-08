import { useCallback, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../auth/context/AuthContext";
import { VoiceWidget } from "../components/VoiceWidget";
import { useVoiceAgent } from "../hooks/useVoiceAgent";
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

  const callTool = useCallback(
    (name, args) =>
      runTool(name, args, {
        token,
        show: setView,
        getPatient: () => patientRef.current,
        getPriority: () => priorityRef.current,
        setPriority: keepPriority,
        openPatient,
      }),
    [token, keepPriority, openPatient],
  );

  const agent = useVoiceAgent({ token, onToolCall: callTool });

  const value = useMemo(
    () => ({ priority, selectPatient, openPatient, loadPriority: () => callTool("morning_round") }),
    [priority, selectPatient, openPatient, callTool],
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
