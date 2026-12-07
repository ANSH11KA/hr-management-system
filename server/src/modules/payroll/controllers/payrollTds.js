// TDS per employee and month (services/tdsService.js), payroll.manage.
// Importing this also plugs TDS into the run calculation.
import { wrap } from "../../../shared/utils/wrap.js";
import * as tds from "../services/tdsService.js";

export const list = wrap(async (req, res) => res.json(await tds.listTds(req.query)));
export const set = wrap(async (req, res) => res.json({ message: "TDS saved.", ...(await tds.setTds(req.params.employeeId, req.body, req.user)) }));
export const useEstimate = wrap(async (req, res) => res.json({ message: "The estimate was copied as this month's TDS. Check it.", ...(await tds.useEstimate(req.params.employeeId, req.body, req.user)) }));
export const importCsv = wrap(async (req, res) => {
  const out = await tds.importTds(req.body, req.user);
  res.json({ message: `${out.imported} TDS line(s) imported.`, ...out });
});
