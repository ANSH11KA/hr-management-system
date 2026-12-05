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

// --- 05 Portals ------------------------------------------------------------
export const getPortalSection = async (companyId) => (await api.get(`${companyUrl(companyId)}/portals`)).data;

export const savePortalSection = async (companyId, payload) =>
  (await api.put(`${companyUrl(companyId)}/portals`, payload)).data;

// --- Audit log -------------------------------------------------------------
export const getAuditLog = async (companyId, { before } = {}) =>
  (await api.get(`${companyUrl(companyId)}/audit`, { params: before ? { before } : {} })).data;
