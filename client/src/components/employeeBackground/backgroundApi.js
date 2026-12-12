import api from "../../api";

// Education, emergency contacts, previous employment and references.
// HR and the employee only (the server refuses anyone else).
export const getBackground = async (employeeId) => (await api.get(`/employees/${employeeId}/background`)).data;
export const getMyBackground = async () => (await api.get("/employees/me/background")).data;
export const saveBackground = async (employeeId, background) => (await api.put(`/employees/${employeeId}/background`, { background })).data;
export const saveMyContacts = async (emergencyContacts) => (await api.put("/employees/me/emergency-contacts", { emergencyContacts })).data;

// kind: "certificate" | "certification" | "experienceLetter"; returns
// { document: { _id, ... } }
export const uploadBackgroundDocument = async (employeeId, file, kind) => {
  const body = new FormData();
  body.append("documents", file);
  body.append("kind", kind);
  return (await api.post(`/employees/${employeeId}/background/documents`, body)).data;
};

// Server errors are keyed "background.<path>" (in fields, from the error
// handler; errors on create); the editors use <path>.
export const errorsFromServer = (error) =>
  Object.fromEntries(Object.entries(error?.response?.data?.fields || error?.response?.data?.errors || {}).map(([path, message]) => [path.replace(/^background\./, ""), message]));

// The resume: one current file (a new one replaces the old). HR for an
// employee, or the employee their own ("me"). Returns { resume, message }.
const resumeBody = (file) => {
  const body = new FormData();
  body.append("documents", file);
  return body;
};
export const replaceResume = async (employeeId, file) => (await api.put(`/employees/${employeeId}/resume`, resumeBody(file))).data;
export const removeResume = async (employeeId) => (await api.delete(`/employees/${employeeId}/resume`)).data;
export const replaceMyResume = async (file) => (await api.put("/employees/me/resume", resumeBody(file))).data;
export const removeMyResume = async () => (await api.delete("/employees/me/resume")).data;
export const openMyResume = async () => (await api.get("/employees/me/resume", { responseType: "blob" })).data;
