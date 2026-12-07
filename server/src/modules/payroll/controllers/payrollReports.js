// Payroll reports (services/reportService.js). ?format=csv downloads.
import { wrap } from "../../../shared/utils/wrap.js";
import { sendCsv, toCsv } from "../../../shared/utils/csv.js";
import * as reports from "../services/reportService.js";

const wantsCsv = (req) => req.query.format === "csv";

export const register = wrap(async (req, res) => {
  const out = await reports.register(req.params.runId);
  if (wantsCsv(req)) return sendCsv(res, out.fileName, toCsv(out.headers, out.rows));
  res.json(out);
});

export const statutory = wrap(async (req, res) => {
  const part = wantsCsv(req) ? String(req.query.part || "") : null;
  const out = await reports.statutory(req.params.runId, part);
  if (part !== null) return sendCsv(res, out.fileName, toCsv(out.headers, out.rows));
  res.json(out);
});

export const bankTransfer = wrap(async (req, res) => {
  const out = await reports.bankTransfer(req.params.runId, req.user, { csv: wantsCsv(req) });
  if (wantsCsv(req)) {
    res.setHeader("Cache-Control", "private, no-store");
    return sendCsv(res, out.fileName, toCsv(out.headers, out.rows));
  }
  res.json(out);
});
