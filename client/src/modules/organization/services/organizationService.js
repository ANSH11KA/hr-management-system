
import api from "../../../api";

const BASE = "/organization";

export const listCompanies = async (status = "all") => {
  const params = status === "all" ? {} : { status };
  const { data } = await api.get(`${BASE}/companies`, { params });
  return data;
};

export const getCompany = async (id) => {
  const { data } = await api.get(`${BASE}/companies/${id}`);
  return data.company;
};

export const createCompany = async (payload) => {
  const { data } = await api.post(`${BASE}/companies`, payload);
  return data;
};

export const updateCompany = async (id, payload) => {
  const { data } = await api.put(`${BASE}/companies/${id}`, payload);
  return data;
};

export const updateCompanyStatus = async (id, isActive) => {
  const { data } = await api.patch(
    `${BASE}/companies/${id}/status`,
    { isActive }
  );
  return data;
};
