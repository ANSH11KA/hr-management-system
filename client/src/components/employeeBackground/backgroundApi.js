import api from "../../api";

// Education, emergency contacts, previous employment and references.
// HR and the employee only (the server refuses anyone else).
export const getBackground = async (employeeId) => (await api.get(`/employees/${employeeId}/background`)).data;
export const getMyBackground = async () => (await api.get("/employees/me/background")).data;
export const saveBackground = async (employeeId, background) => (await api.put(`/employees/${employeeId}/background`, { background })).data;
export const saveMyContacts = async (emergencyContacts) => (await api.put("/employees/me/emergency-contacts", { emergencyContacts })).data;

// kind: "certificate" | "experienceLetter"; returns { document: { _id, ... } }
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
