import { wrap } from "../../../shared/utils/wrap.js";
import { sendCsv, toCsv } from "../../../shared/utils/csv.js";
import { auditCsv, listAudit } from "../services/accessAuditService.js";

// GET /access/audit (role.read). ?format=csv downloads up to 5000 rows.
export const accessAudit = wrap(async (req, res) => {
  if (req.query.format === "csv") {
    const out = await listAudit(req.query, { csv: true });
    const { header, rows } = auditCsv(out.items);
    if (out.truncated) res.setHeader("X-Truncated", "true");
    return sendCsv(res, `access-audit-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(header, rows));
  }
  res.json(await listAudit(req.query));
});