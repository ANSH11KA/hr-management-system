// Celebrations and awards: API calls (formatting in celebrationFormat.js).
import api from "../../api";

export const celebrationsApi = {
  upcoming: () => api.get("/celebrations").then((r) => r.data),
  wish: (employeeId, kind) => api.post("/celebrations/wishes", { employeeId, kind }).then((r) => r.data),
  pastAwards: (limit) => api.get("/awards/past", { params: { limit } }).then((r) => r.data),
  photo: (employeeId) => api.get(`/celebrations/photo/${employeeId}`, { responseType: "blob" }).then((r) => r.data),
  setHideBirthday: (hideBirthday) => api.put("/celebrations/me", { hideBirthday }).then((r) => r.data),
  currentAwards: () => api.get("/awards/current").then((r) => r.data),
  employeeAwards: (employeeId) => api.get(`/awards/employee/${employeeId}`).then((r) => r.data),
  manage: (params) => api.get("/awards", { params }).then((r) => r.data),
  candidates: () => api.get("/awards/employees").then((r) => r.data),
  give: (body) => api.post("/awards", body).then((r) => r.data),
  update: (id, body) => api.put(`/awards/${id}`, body).then((r) => r.data),
  withdraw: (id, reason) => api.post(`/awards/${id}/withdraw`, { reason }).then((r) => r.data),
  history: (id) => api.get(`/awards/${id}/history`).then((r) => r.data),
};

export * from "./celebrationFormat";
