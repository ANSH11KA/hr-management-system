// Statutory rule sets: list (seeded on first use), add a version, edit,
// verify. services/statutoryRules.js has the rules themselves.
import StatutoryRule from "../models/StatutoryRule.js";
import { objectId } from "../../../shared/validation/inputs.js";
import { RULE_KINDS, SEED_RULES, monthEnd, normaliseRule, ruleInForce, stateKey } from "./statutoryRules.js";

const fail = (statusCode, message, fields) => Object.assign(new Error(message), { statusCode, ...(fields ? { fields } : {}) });

// Rules used by an approved or locked payroll run can't be edited (add a
// new version instead). Set by the payroll run module (avoids an import
// cycle); returns true when the rule is in use.
export const ruleUseCheck = { inApprovedRun: async () => false };

export const ensureSeedRules = async () => {
  const existing = await StatutoryRule.find({}).select("kind stateKey effectiveFrom").lean();
  const have = new Set(existing.map((r) => `${r.kind}|${r.stateKey}|${r.effectiveFrom}`));
  const missing = SEED_RULES.filter((r) => !have.has(`${r.kind}|${r.stateKey}|${r.effectiveFrom}`));
  if (!missing.length) return 0;
  await StatutoryRule.bulkWrite(
    missing.map((rule) => ({
      updateOne: {
        filter: { kind: rule.kind, stateKey: rule.stateKey, effectiveFrom: rule.effectiveFrom },
        update: { $setOnInsert: { ...rule, version: 1, status: "not_verified", seeded: true, history: [{ action: "seeded", version: 1, at: new Date(), by: null, note: "" }] } },
        upsert: true,
      },
    })),
    { ordered: false }
  );
  return missing.length;
};

export const listRules = async (query = {}) => {
  await ensureSeedRules();
  const filter = {};
  if (query.kind) {
    if (!RULE_KINDS.includes(query.kind)) throw fail(400, `Kind must be one of: ${RULE_KINDS.join(", ")}.`);
    filter.kind = query.kind;
  }
  if (query.state) filter.stateKey = stateKey(query.state);
  const rules = await StatutoryRule.find(filter).select("-history").populate("verifiedBy", "name").sort({ kind: 1, stateKey: 1, effectiveFrom: -1 }).lean();
  return { rules };
};

export const getRule = async (id) => {
  objectId(id, { label: "Rule", required: true });
  const rule = await StatutoryRule.findById(id).populate("verifiedBy changedBy history.by", "name").lean();
  if (!rule) throw fail(404, "Rule not found.");
  return rule;
};

export const createRule = async (body, user) => {
  const values = normaliseRule(body);
  if (await StatutoryRule.exists({ kind: values.kind, stateKey: values.stateKey, effectiveFrom: values.effectiveFrom })) {
    throw fail(409, "A rule for this kind, state and date already exists; edit it or choose another date.");
  }
  const rule = await StatutoryRule.create({
    ...values,
    version: 1,
    status: "not_verified",
    changedBy: user._id,
    history: [{ action: "created", version: 1, at: new Date(), by: user._id, note: String(body.note || "").trim().slice(0, 500) }],
  });
  return rule.toObject();
};

export const updateRule = async (id, body, user) => {
  objectId(id, { label: "Rule", required: true });
  const existing = await StatutoryRule.findById(id).lean();
  if (!existing) throw fail(404, "Rule not found.");
  if (await ruleUseCheck.inApprovedRun(existing._id)) {
    throw fail(409, "An approved payroll run used this rule. Add a new version with a later effective date instead.");
  }
  const values = normaliseRule(body, existing);
  const changed = ["effectiveFrom", "params", "source"].some((key) => JSON.stringify(values[key]) !== JSON.stringify(existing[key]));
  if (!changed) return { changed: false, rule: existing };
  if (values.effectiveFrom !== existing.effectiveFrom && (await StatutoryRule.exists({ _id: { $ne: existing._id }, kind: existing.kind, stateKey: existing.stateKey, effectiveFrom: values.effectiveFrom }))) {
    throw fail(409, "Another version already starts on that date.");
  }
  const version = existing.version + 1;
  const rule = await StatutoryRule.findOneAndUpdate(
    { _id: existing._id, version: existing.version },
    {
      $set: { effectiveFrom: values.effectiveFrom, params: values.params, source: values.source, version, status: "not_verified", verifiedBy: null, verifiedAt: null, changedBy: user._id },
      $push: { history: { action: "updated", version, at: new Date(), by: user._id, note: String(body.note || "").trim().slice(0, 500) } },
    },
    { returnDocument: "after" }
  ).lean();
  if (!rule) throw fail(409, "Someone else changed this rule. Reload and try again.");
  return { changed: true, rule };
};

// Verify: someone other than whoever last changed it.
export const verifyRule = async (id, body, user) => {
  objectId(id, { label: "Rule", required: true });
  const existing = await StatutoryRule.findById(id).lean();
  if (!existing) throw fail(404, "Rule not found.");
  if (existing.status === "verified") throw fail(409, "This rule is already verified.");
  if (existing.changedBy && String(existing.changedBy) === String(user._id)) throw fail(403, "You changed this rule last; someone else must verify it.");
  if (body.version !== undefined && Number(body.version) !== existing.version) throw fail(409, "The rule changed since you opened it. Reload and check it again.");
  const at = new Date();
  const rule = await StatutoryRule.findOneAndUpdate(
    { _id: existing._id, version: existing.version, status: "not_verified" },
    {
      $set: { status: "verified", verifiedBy: user._id, verifiedAt: at },
      $push: { history: { action: "verified", version: existing.version, at, by: user._id, note: String(body.note || "").trim().slice(0, 500) } },
    },
    { returnDocument: "after" }
  ).lean();
  if (!rule) throw fail(409, "The rule changed since you opened it. Reload and check it again.");
  return rule;
};

// Every rule in force for a payroll month: { PF, ESI, TDS, PT: Map, LWF: Map }.
// PT / LWF maps are keyed by stateKey.
export const rulesForMonth = async (month) => {
  await ensureSeedRules();
  const date = monthEnd(month);
  const rules = await StatutoryRule.find({ effectiveFrom: { $lte: date } }).select("-history").populate("verifiedBy", "name").lean();
  const byState = (kind) => {
    const map = new Map();
    for (const key of new Set(rules.filter((r) => r.kind === kind).map((r) => r.stateKey))) {
      map.set(key, ruleInForce(rules, { kind, state: key, date }));
    }
    return map;
  };
  return {
    date,
    PF: ruleInForce(rules, { kind: "PF", date }),
    ESI: ruleInForce(rules, { kind: "ESI", date }),
    TDS: ruleInForce(rules, { kind: "TDS", date }),
    PT: byState("PT"),
    LWF: byState("LWF"),
  };
};
