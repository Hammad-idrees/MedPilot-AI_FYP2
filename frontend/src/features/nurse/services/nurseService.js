import { httpRequest } from "../../../services/httpClient";

// The patients of the doctors this nurse is linked to: name, age, sex, height, weight and the doctor. No phone number or national ID.
export const fetchNursePatients = (token) => httpRequest("/patients/nurse", { token });
