import { httpRequest } from "../../../services/httpClient";

export async function getResearchDataset(token) {
  return await httpRequest("/research/dataset", { method: "GET", token });
}
