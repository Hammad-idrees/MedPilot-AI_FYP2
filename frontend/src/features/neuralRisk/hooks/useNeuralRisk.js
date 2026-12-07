import { useCallback, useRef, useState } from "react";
import { useAuth } from "../../auth/context/AuthContext";
import { runNeuralRisk } from "../services/neuralRiskService";

/** Runs the model on demand; a slow older answer never replaces a newer one. */
export function useNeuralRisk() {
  const { token } = useAuth();
  const [state, setState] = useState({ loading: false, result: null, error: null });
  const latest = useRef(0);

  const run = useCallback(
    async (body) => {
      const id = ++latest.current;
      setState({ loading: true, result: null, error: null });
      try {
        const data = await runNeuralRisk(token, body);
        if (id === latest.current) setState({ loading: false, result: data?.result ?? null, error: null });
      } catch (error) {
        if (id === latest.current) setState({ loading: false, result: null, error });
      }
    },
    [token],
  );

  return { ...state, run };
}
