import api from "../../../api";

// Company Profile section and document endpoints.
const companyUrl = (companyId) => `/organization/companies/${companyId}`;

export const saveBasicSection = async (companyId, payload) => {
  const { data } = await api.put(`${companyUrl(companyId)}/basic`, payload);
  return data.company;
};

export const getLegalSection = async (companyId) => {
  const { data } = await api.get(`${companyUrl(companyId)}/legal`);
  return data;
};

export const saveLegalSection = async (companyId, payload) => {
  const { data } = await api.put(`${companyUrl(companyId)}/legal`, payload);
  return data;
};

export const getTaxSection = async (companyId) => {
  const { data } = await api.get(`${companyUrl(companyId)}/tax`);
  return data;
};

export const saveTaxSection = async (companyId, payload) => {
  const { data } = await api.put(`${companyUrl(companyId)}/tax`, payload);
  return data;
};

// Uploads one file into the company document store; returns the document.
export const uploadCompanyDocument = async (companyId, file, { category, number } = {}) => {
  const form = new FormData();
  form.append("file", file);
  form.append("category", category);
  if (number) form.append("number", number);

  const { data } = await api.post(`${companyUrl(companyId)}/documents`, form);
  return data.document;
};

// Downloads a stored document as a File (for viewing or re-running OCR).
export const fetchCompanyDocument = async (companyId, document) => {
  const response = await api.get(`${companyUrl(companyId)}/documents/${document._id}/file`, {
    responseType: "blob",
  });
  return new File([response.data], document.file?.originalName || "document", {
    type: document.file?.mimeType || response.data.type,
  });
};

// Field errors sent by the server ({ "tans.1.tan": "..." }), or null.
export const serverFieldErrors = (error) => error?.response?.data?.fields || null;

// --- 04 Bank accounts ----------------------------------------------------
export const listBankAccounts = async (companyId) => {
  const { data } = await api.get(`${companyUrl(companyId)}/bank-accounts`);
  return data.accounts;
};

// Each returns { account, company } (company carries the refreshed profile).
export const createBankAccount = async (companyId, payload) =>
  (await api.post(`${companyUrl(companyId)}/bank-accounts`, payload)).data;

export const updateBankAccount = async (companyId, accountId, payload) =>
  (await api.put(`${companyUrl(companyId)}/bank-accounts/${accountId}`, payload)).data;

export const reviewBankAccount = async (companyId, accountId, action, body = {}) =>
  (await api.post(`${companyUrl(companyId)}/bank-accounts/${accountId}/${action}`, body)).data;

export const lookupIfsc = async (ifsc) => (await api.get(`/organization/ifsc/${encodeURIComponent(ifsc)}`)).data;

// The bundled list of Indian banks ([{ name, codes }]), loaded once per page.
let banksRequest = null;
export const listBanks = () => {
  banksRequest ||= api
    .get("/organization/banks")
    .then((response) => response.data.banks)
    .catch((error) => {
      banksRequest = null;
      throw error;
    });
  return banksRequest;
};

// --- 05 Portals ------------------------------------------------------------
export const getPortalSection = async (companyId) => (await api.get(`${companyUrl(companyId)}/portals`)).data;

export const savePortalSection = async (companyId, payload) =>
  (await api.put(`${companyUrl(companyId)}/portals`, payload)).data;

// --- Audit log -------------------------------------------------------------
export const getAuditLog = async (companyId, { before } = {}) =>
  (await api.get(`${companyUrl(companyId)}/audit`, { params: before ? { before } : {} })).data;

// --- 06 Signatories, 07 Contact, 09 Settings --------------------------------
export const getSignatorySection = async (companyId) => (await api.get(`${companyUrl(companyId)}/signatories`)).data;

export const saveSignatorySection = async (companyId, payload) =>
  (await api.put(`${companyUrl(companyId)}/signatories`, payload)).data;

// DSC secrets (dsc.secret.read + the user's password; audited) and custody.
export const revealDscSecret = async (companyId, dscId, field, password) =>
  (await api.post(`${companyUrl(companyId)}/dscs/${dscId}/reveal`, { field, password })).data.value;

export const clearDscDownloadKey = async (companyId, dscId) =>
  (await api.post(`${companyUrl(companyId)}/dscs/${dscId}/clear-download-key`)).data;

// action: issue (body { employeeId }) | cancel-issue | accept-return
export const dscCustodyAction = async (companyId, dscId, action, body = {}) =>
  (await api.post(`${companyUrl(companyId)}/dscs/${dscId}/${action}`, body)).data;

// Employees to issue a DSC to (HR: everyone), by name or employee ID.
export const searchEmployees = async (search) => {
  const { data } = await api.get("/employees", { params: { search, limit: 20 } });
  const items = Array.isArray(data?.items) ? data.items : [];
  return items.filter((employee) => !["terminated", "inactive"].includes(employee.employmentStatus));
};

// My DSCs.
export const listMyDscs = async () => (await api.get("/dscs/me")).data.dscs;

// action: accept | decline | return
export const myDscAction = async (dscId, action) => (await api.post(`/dscs/${dscId}/${action}`)).data;

export const saveContactSection = async (companyId, payload) =>
  (await api.put(`${companyUrl(companyId)}/contact`, payload)).data.company;

export const saveSettingsSection = async (companyId, payload) =>
  (await api.put(`${companyUrl(companyId)}/settings`, payload)).data.company;

// --- 08 Documents ------------------------------------------------------------
export const listCompanyDocuments = async (companyId) => (await api.get(`${companyUrl(companyId)}/documents`)).data.documents;

// Upload into the document library (08), with optional metadata.
export const uploadLibraryDocument = async (companyId, file, { category, number, issuedOn, expiresOn } = {}) => {
  const form = new FormData();
  form.append("file", file);
  form.append("category", category || "other");
  form.append("source", "library");
  if (number) form.append("number", number);
  if (issuedOn) form.append("issuedOn", issuedOn);
  if (expiresOn) form.append("expiresOn", expiresOn);
  return (await api.post(`${companyUrl(companyId)}/documents`, form)).data.document;
};

export const updateCompanyDocument = async (companyId, documentId, payload) =>
  (await api.put(`${companyUrl(companyId)}/documents/${documentId}`, payload)).data;

export const reviewCompanyDocument = async (companyId, documentId, payload) =>
  (await api.post(`${companyUrl(companyId)}/documents/${documentId}/review`, payload)).data;

export const deleteCompanyDocument = async (companyId, documentId) =>
  (await api.delete(`${companyUrl(companyId)}/documents/${documentId}`)).data;
