import api from "../../../api";

// Create employee: drafts, the create request, invites, lookups.

export const listDrafts = async () => (await api.get("/employee-drafts")).data.drafts || [];
export const getDraft = async (id) => (await api.get(`/employee-drafts/${id}`)).data;
export const createDraft = async (data, sectionStatus) => (await api.post("/employee-drafts", { data, sectionStatus })).data;
export const saveDraft = async (id, { data, sectionStatus, revision }) =>
  (await api.put(`/employee-drafts/${id}`, { data, sectionStatus, revision })).data;
export const deleteDraft = async (id) => (await api.delete(`/employee-drafts/${id}`)).data;

// payload: toCreatePayload(form); files: [{ file, type }]; profilePicture: File | null
export const createEmployee = async (payload, { files = [], profilePicture = null } = {}) => {
  const body = new FormData();
  for (const [key, value] of Object.entries(payload)) {
    if (value === undefined || value === null) continue;
    body.append(key, typeof value === "object" ? JSON.stringify(value) : String(value));
  }
  if (profilePicture) body.append("profilePicture", profilePicture);
  files.forEach(({ file }) => body.append("documents", file));
  if (files.length) body.append("documentTypes", JSON.stringify(files.map(({ type }) => type)));
  return (await api.post("/employees", body)).data;
};

export const regenerateInvite = async (employeeId) => (await api.post(`/employees/${employeeId}/invite`)).data;

// The PIN directory's names for a PIN (state, districts, post offices),
// upper case, as the server accepts them (placeCheck.js). Empty when the
// PIN isn't known or the directory isn't installed.
const pinNames = new Map();
export const directoryNamesForPin = (pin) => {
  if (!pinNames.has(pin)) {
    const request = api.get(`/organization/pincode/${pin}`).then(({ data }) =>
      [data?.state, ...(data?.districts || []), ...(data?.offices || []).map((office) => office?.name)]
        .filter(Boolean)
        .map((name) => String(name).trim().toUpperCase())
    );
    request.catch(() => pinNames.delete(pin));
    pinNames.set(pin, request);
  }
  return pinNames.get(pin);
};

export const lookupIfsc = async (ifsc) => (await api.get(`/organization/ifsc/${encodeURIComponent(ifsc)}`)).data;

// Active managers (for "Reporting manager").
export const listManagers = async () => {
  const all = [];
  for (let page = 1, pages = 1; page <= pages && page <= 20; page += 1) {
    const { data } = await api.get("/employees", { params: { page, limit: 100 } });
    all.push(...(data.items || []));
    pages = Math.max(1, Number(data.pages) || 1);
  }
  return all.filter(
    (employee) =>
      employee.user?.role === "manager" &&
      !["inactive", "terminated"].includes(employee.employmentStatus) &&
      employee.user?.isActive !== false
  );
};

export const inviteUrl = (token) => `${window.location.origin}/set-password/${token}`;

// Public set-password page.
export const getInvite = async (token) => (await api.get(`/auth/invite/${encodeURIComponent(token)}`)).data;
export const acceptInvite = async (token, password) =>
  (await api.post(`/auth/invite/${encodeURIComponent(token)}`, { password })).data;
