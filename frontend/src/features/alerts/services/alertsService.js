import { httpRequest } from "../../../services/httpClient";

const get = (path, token) => httpRequest(path, { method: "GET", token });
const post = (path, token, body) => httpRequest(path, { method: "POST", token, body });

export const listAlerts = (token, { status = "open" } = {}) => get(`/doctor/alerts?status=${status}`, token);
export const getUnreadCount = (token) => get("/doctor/alerts/unread-count", token);
export const acknowledgeAlert = (token, id) => post(`/doctor/alerts/${id}/acknowledge`, token);
export const resolveAlert = (token, id) => post(`/doctor/alerts/${id}/resolve`, token);

export const listFollowUps = (token, { status = "OPEN" } = {}) => get(`/doctor/follow-ups?status=${status}`, token);
export const createFollowUp = (token, payload) => post("/doctor/follow-ups", token, payload);
export const completeFollowUp = (token, id) => post(`/doctor/follow-ups/${id}/complete`, token);
export const cancelFollowUp = (token, id) => post(`/doctor/follow-ups/${id}/cancel`, token);
