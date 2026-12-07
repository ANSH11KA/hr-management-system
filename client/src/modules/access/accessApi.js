// Access-control API calls (roles, user access, audit).
import api from "../../api";
import { downloadFromApi, blobErrorMessage } from "../../utils/download";

const data = (promise) => promise.then((response) => response.data);

export const accessApi = {
  catalogue: () => data(api.get("/access/catalogue")),

  roles: () => data(api.get("/roles")),
  role: (id) => data(api.get(`/roles/${id}`)),
  impact: (id) => data(api.get(`/roles/${id}/impact`)),
  createRole: (body) => data(api.post("/roles", body)),
  copyRole: (id, body) => data(api.post(`/roles/${id}/copy`, body)),
  updateRole: (id, body) => data(api.put(`/roles/${id}`, body)),
  deactivateRole: (id, body) => data(api.post(`/roles/${id}/deactivate`, body)),
  activateRole: (id, body) => data(api.post(`/roles/${id}/activate`, body)),

  users: (params) => data(api.get("/access/users", { params })),
  user: (id) => data(api.get(`/access/users/${id}`)),
  change: (id, body) => data(api.post(`/access/users/${id}/changes`, body)),

  audit: (params) => data(api.get("/access/audit", { params })),
};

export const downloadAuditCsv = async (params) => {
  try {
    await downloadFromApi("/access/audit", { params: { ...params, format: "csv" }, fallbackName: "access-audit.csv" });
  } catch (error) {
    throw new Error((await blobErrorMessage(error, "Download failed.")) || error?.message || "Download failed.", { cause: error });
  }
};
