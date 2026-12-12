import { storageUsage } from "../../../shared/storage/fileStore.js";
import { WARN_PERCENT } from "../../../shared/storage/storageConfig.js";
import { wrap } from "../../../shared/utils/wrap.js";

// GET /storage/usage: how much of the file storage budget is used.
// { driver, files, usedBytes, budgetBytes, percent, level: ok|warn|full, text, warnPercent }
export const getStorageUsage = wrap(async (req, res) => {
  res.json({ ...(await storageUsage()), warnPercent: WARN_PERCENT });
});
