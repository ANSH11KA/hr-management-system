import api from "../../../api";

const BASE = "/organization/locations";

export const LOCATION_TYPES = [
  "Head Office",
  "Branch Office",
  "Project Site",
  "Construction Site",
  "IT Office",
  "Remote",
  "Other",
];

export const listLocations = async (filters = {}) => {
  const params = {};

  if (filters.company) params.company = filters.company;

  if (filters.businessUnit) {
    params.businessUnit = filters.businessUnit;
  }

  if (filters.type) params.type = filters.type;

  if (filters.status && filters.status !== "all") {
    params.status = filters.status;
  }

  const { data } = await api.get(BASE, { params });
  return data.locations || [];
};

export const createLocation = async (payload) => {
  const { data } = await api.post(BASE, payload);
  return data;
};

export const updateLocation = async (id, payload) => {
  const { data } = await api.put(`${BASE}/${id}`, payload);
  return data;
};

export const updateLocationStatus = async (id, isActive) => {
  const { data } = await api.patch(`${BASE}/${id}/status`, {
    isActive,
  });
  return data;
};