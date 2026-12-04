import api from "../../../api";

const BASE = "/organization/job-levels";

export const listJobLevels = async (company = "", status = "all") => {
  const params = {};

  if (company) params.company = company;
  if (status !== "all") params.status = status;

  const { data } = await api.get(BASE, { params });
  return data.jobLevels || [];
};

export const createJobLevel = async (payload) => {
  const { data } = await api.post(BASE, payload);
  return data;
};

export const updateJobLevel = async (id, payload) => {
  const { data } = await api.put(`${BASE}/${id}`, payload);
  return data;
};

export const updateJobLevelStatus = async (id, isActive) => {
  const { data } = await api.patch(`${BASE}/${id}/status`, { isActive });
  return data;
};