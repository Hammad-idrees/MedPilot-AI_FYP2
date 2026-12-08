import { httpRequest } from "../../../services/httpClient";

export const fetchVoiceToken = (token) => httpRequest("/voice/token", { method: "POST", token });
