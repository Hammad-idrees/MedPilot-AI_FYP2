import { httpRequest } from "../../../services/httpClient";

export async function listDoctors(token) {
  return await httpRequest("/users/doctors", {
    method: "GET",
    token,
  });
}

