import { httpRequest } from "../../../services/httpClient";

export async function createDoctor(token, payload) {
  return await httpRequest("/auth/admin/create-doctor", {
    method: "POST",
    token,
    body: payload,
  });
}

export async function createReceptionist(token, payload) {
  return await httpRequest("/auth/admin/create-receptionist", {
    method: "POST",
    token,
    body: payload,
  });
}

export async function createStaff(token, payload) {
  return await httpRequest("/auth/admin/create-staff", {
    method: "POST",
    token,
    body: payload,
  });
}

// --- System Admin user management

export async function adminListUsers(token, { role } = {}) {
  const qs = role ? `?role=${encodeURIComponent(role)}` : "";
  return await httpRequest(`/admin/users${qs}`, {
    method: "GET",
    token,
  });
}

export async function adminGetUser(token, userId) {
  return await httpRequest(`/admin/users/${userId}`, {
    method: "GET",
    token,
  });
}

export async function adminUpdateUser(token, userId, payload) {
  return await httpRequest(`/admin/users/${userId}`, {
    method: "PATCH",
    token,
    body: payload,
  });
}

// Replaces the doctors a nurse works for; the nurse then sees exactly those doctors' patients.
export async function adminSetNurseDoctors(token, userId, doctorIds) {
  return await httpRequest(`/admin/users/${userId}/doctors`, {
    method: "PUT",
    token,
    body: { doctorIds },
  });
}

export async function adminDeleteUser(token, userId) {
  return await httpRequest(`/admin/users/${userId}`, {
    method: "DELETE",
    token,
  });
}

