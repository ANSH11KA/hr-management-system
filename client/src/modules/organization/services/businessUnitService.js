
import api from "../../../api";

const BASE = "/organization/business-units";

export const listBusinessUnits = async (company = "", status = "all") => {
  const params = {};

  if (company) params.company = company;
  if (status !== "all") params.status = status;

  const { data } = await api.get(BASE, { params });
  return data.businessUnits || [];
};

export const createBusinessUnit = async (payload) => {
  const { data } = await api.post(BASE, payload);
  return data;
};

export const updateBusinessUnit = async (id, payload) => {
  const { data } = await api.put(`${BASE}/${id}`, payload);
  return data;
};

export const updateBusinessUnitStatus = async (id, isActive) => {
  const { data } = await api.patch(`${BASE}/${id}/status`, { isActive });
  return data;
};
