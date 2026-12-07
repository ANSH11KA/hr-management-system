import api from "../../../api";

const BASE = "/organization/transfers";

export const TRANSFER_TYPES = [
  "Business Unit Transfer",
  "Department Transfer",
  "Designation Change",
  "Location Transfer",
  "Manager Change",
  "Promotion",
  "Multiple Changes",
];

// Also "Correction": HR's "Correct a mistake", applied at once and listed
// only when filtered by this type.
export const RECORD_TYPES = [...TRANSFER_TYPES, "Correction"];

// POST /employees/:id/corrections { to, reason }
export const correctEmployeeRecord = async (employeeId, payload) => {
  const { data } = await api.post(`/employees/${employeeId}/corrections`, payload);
  return data;
};

export const TRANSFER_STATUSES = [
  "Draft",
  "Pending",
  "Approved",
  "Rejected",
  "Cancelled",
  "Applied",
];

export const listEmployeeTransfers = async (filters = {}) => {
  const params = {};

  if (filters.employeeId) params.employeeId = filters.employeeId;
  if (filters.status && filters.status !== "all") {
    params.status = filters.status;
  }
  if (filters.transferType && filters.transferType !== "all") {
    params.transferType = filters.transferType;
  }

  if (filters.page) params.page = filters.page;
  if (filters.limit) params.limit = filters.limit;

  const { data } = await api.get(BASE, { params });
  return data;
};

export const getEmployeeTransfer = async (id) => {
  const { data } = await api.get(`${BASE}/${id}`);
  return data.transfer;
};

export const createEmployeeTransfer = async (payload) => {
  const { data } = await api.post(BASE, payload);
  return data;
};

export const submitEmployeeTransfer = async (id) => {
  const { data } = await api.patch(`${BASE}/${id}/submit`);
  return data;
};

export const reviewEmployeeTransfer = async (
  id,
  decision,
  rejectionReason = ""
) => {
  const { data } = await api.patch(`${BASE}/${id}/review`, {
    decision,
    rejectionReason,
  });
  return data;
};

export const cancelEmployeeTransfer = async (id) => {
  const { data } = await api.patch(`${BASE}/${id}/cancel`);
  return data;
};

export const applyEmployeeTransfer = async (id) => {
  const { data } = await api.patch(`${BASE}/${id}/apply`);
  return data;
};
