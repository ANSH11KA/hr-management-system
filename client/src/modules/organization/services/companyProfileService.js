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
