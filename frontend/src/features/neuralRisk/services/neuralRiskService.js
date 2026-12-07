import { httpRequest } from "../../../services/httpClient";

// Measurements only: the route refuses unknown fields, so no name, record id or date of birth can be sent.
export const runNeuralRisk = (token, measurements) =>
  httpRequest("/predictive/neural-risk", { method: "POST", token, body: measurements });
