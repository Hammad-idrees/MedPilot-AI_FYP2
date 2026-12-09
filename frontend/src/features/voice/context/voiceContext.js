import { createContext, useContext } from "react";

// Pages work without the voice assistant (tests, other roles): the default does nothing.
export const VoiceContext = createContext({ selectPatient: () => {} });

export const useVoice = () => useContext(VoiceContext);
