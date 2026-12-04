
import api from "../../../api";

const BASE = "/organization/departments";

export const listDepartments = async (filters = {}) => {
  const params = {};

  if (filters.company) params.company = filters.company;
  if (filters.businessUnit) params.businessUnit = filters.businessUnit;
  if (filters.status && filters.status !== "all") {
    params.status = filters.status;
  }

  const { data } = await api.get(BASE, { params });
  return data.departments || [];
};

export const createDepartment = async (payload) => {
  const { data } = await api.post(BASE, payload);
  return data;
};

export const updateDepartment = async (id, payload) => {
  const { data } = await api.put(`${BASE}/${id}`, payload);
  return data;
};

export const updateDepartmentStatus = async (id, isActive) => {
  const { data } = await api.patch(`${BASE}/${id}/status`, { isActive });
  return data;
};
