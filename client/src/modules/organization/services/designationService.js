
import api from "../../../api";

const BASE = "/organization/designations";

export const listDesignations = async (filters = {}) => {
  const params = {};

  if (filters.company) params.company = filters.company;
  if (filters.businessUnit) params.businessUnit = filters.businessUnit;
  if (filters.department) params.department = filters.department;
  if (filters.status && filters.status !== "all") {
    params.status = filters.status;
  }

  const { data } = await api.get(BASE, { params });
  return data.designations || [];
};

export const createDesignation = async (payload) => {
  const { data } = await api.post(BASE, payload);
  return data;
};

export const updateDesignation = async (id, payload) => {
  const { data } = await api.put(`${BASE}/${id}`, payload);
  return data;
};

export const updateDesignationStatus = async (id, isActive) => {
  const { data } = await api.patch(`${BASE}/${id}/status`, { isActive });
  return data;
};
