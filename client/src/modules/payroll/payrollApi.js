// Payroll API calls. Amounts sent as rupees where the server says so
// (CTC, one-offs, TDS, component amounts); template line amounts and
// statutory rule parameters are paise.
import api from "../../api";
import { downloadFromApi, blobErrorMessage } from "../../utils/download";

const data = (promise) => promise.then((response) => response.data);

export const payrollApi = {
  companies: () => data(api.get("/payroll/companies")),

  settings: (companyId) => data(api.get(`/payroll/settings/${companyId}`)),
  saveSettings: (companyId, body) => data(api.put(`/payroll/settings/${companyId}`, body)),

  components: (companyId) => data(api.get(`/payroll/components/${companyId}`)),
  addComponent: (companyId, body) => data(api.post(`/payroll/components/${companyId}`, body)),
  saveComponent: (id, body) => data(api.put(`/payroll/component/${id}`, body)),

  rules: (params) => data(api.get("/payroll/statutory", { params })),
  rule: (id) => data(api.get(`/payroll/statutory/${id}`)),
  addRule: (body) => data(api.post("/payroll/statutory", body)),
  saveRule: (id, body) => data(api.put(`/payroll/statutory/${id}`, body)),
  verifyRule: (id, body) => data(api.post(`/payroll/statutory/${id}/verify`, body)),

  templates: (companyId) => data(api.get(`/payroll/templates/${companyId}`)),
  addTemplate: (companyId, body) => data(api.post(`/payroll/templates/${companyId}`, body)),
  saveTemplate: (id, body) => data(api.put(`/payroll/template/${id}`, body)),
  templateAction: (id, action) => data(api.post(`/payroll/template/${id}/state`, { action })),

  roster: (companyId) => data(api.get("/payroll/assignments", { params: { companyId } })),
  salaryHistory: (employeeId) => data(api.get(`/payroll/assignments/employee/${employeeId}`)),
  previewSalary: (body) => data(api.post("/payroll/assignments/preview", body)),
  assignSalary: (body) => data(api.post("/payroll/assignments", body)),
  proposals: (companyId) => data(api.get("/payroll/proposals", { params: { companyId } })),
  confirmProposal: (id, body) => data(api.post(`/payroll/proposals/${id}/confirm`, body)),
  rejectProposal: (id, body) => data(api.post(`/payroll/proposals/${id}/reject`, body)),

  runs: (companyId) => data(api.get("/payroll/runs", { params: { companyId } })),
  run: (id) => data(api.get(`/payroll/runs/${id}`)),
  entry: (runId, entryId) => data(api.get(`/payroll/runs/${runId}/entries/${entryId}`)),
  createRun: (body) => data(api.post("/payroll/runs", body)),
  calculate: (id) => data(api.post(`/payroll/runs/${id}/calculate`)),
  addOneOff: (runId, entryId, body) => data(api.post(`/payroll/runs/${runId}/entries/${entryId}/one-offs`, body)),
  removeOneOff: (runId, entryId, lineId) => data(api.delete(`/payroll/runs/${runId}/entries/${entryId}/one-offs/${lineId}`)),
  submit: (id) => data(api.post(`/payroll/runs/${id}/submit`)),
  returnRun: (id, note) => data(api.post(`/payroll/runs/${id}/return`, { note })),
  approve: (id) => data(api.post(`/payroll/runs/${id}/approve`)),
  lock: (id) => data(api.post(`/payroll/runs/${id}/lock`)),
  carryOvers: (companyId) => data(api.get("/payroll/carry-overs", { params: { companyId } })),

  tds: (companyId, month) => data(api.get("/payroll/tds", { params: { companyId, month } })),
  setTds: (employeeId, body) => data(api.put(`/payroll/tds/${employeeId}`, body)),
  useEstimate: (employeeId, body) => data(api.post(`/payroll/tds/${employeeId}/use-estimate`, body)),
  importTds: (body) => data(api.post("/payroll/tds/import", body)),

  register: (runId) => data(api.get(`/payroll/runs/${runId}/reports/register`)),
  statutory: (runId) => data(api.get(`/payroll/runs/${runId}/reports/statutory`)),
  bankTransfer: (runId) => data(api.get(`/payroll/runs/${runId}/reports/bank-transfer`)),
};

// Downloads; errors arrive as a Blob, so their message is read from it.
const download = async (url, params, fallbackName) => {
  try {
    await downloadFromApi(url, { params, fallbackName });
  } catch (error) {
    throw new Error((await blobErrorMessage(error, "Download failed.")) || error?.message || "Download failed.", { cause: error });
  }
};

export const downloads = {
  register: (runId) => download(`/payroll/runs/${runId}/reports/register`, { format: "csv" }, "payroll-register.csv"),
  statutory: (runId, part) => download(`/payroll/runs/${runId}/reports/statutory`, { format: "csv", part }, `statutory-${part}.csv`),
  bankTransfer: (runId) => download(`/payroll/runs/${runId}/reports/bank-transfer`, { format: "csv" }, "bank-transfer.csv"),
  payslip: (entryId) => download(`/payroll/payslips/${entryId}/pdf`, undefined, "payslip.pdf"),
  myPayslip: (entryId) => download(`/payslips/me/${entryId}/pdf`, undefined, "payslip.pdf"),
};
