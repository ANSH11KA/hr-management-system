// Policy acknowledgements (per version), the who-hasn't-acknowledged
// report and notifications when a policy or a new version is published.
import Employee from "../../employees/models/Employee.js";
import Policy from "../models/Policy.js";
import PolicyAcknowledgement from "../models/PolicyAcknowledgement.js";
import { notify } from "../../notifications/services/notify.js";
import { toCsv } from "../../../shared/utils/csv.js";
import { objectId } from "../../../shared/validation/inputs.js";
import { audienceIncludes, currentVersionOf } from "./policyRules.js";
import { visibleTo } from "./policyService.js";

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const ACTIVE = ["active", "probation"];
const nameOf = (e) => [e?.personal?.firstName, e?.personal?.lastName].filter(Boolean).join(" ") || e?.user?.name || e?.employeeId || "Employee";
const ymd = (date) => (date ? new Date(new Date(date).getTime() + 5.5 * 3600000).toISOString().slice(0, 10) : "");

// --------------------------------------------------
// Acknowledge (the employee, for the current version)
// --------------------------------------------------

export const acknowledgePolicy = async (policyId, { employee, user }) => {
  objectId(policyId, { label: "Policy", required: true });
  if (!employee) throw fail(403, "Employee profile not found. Please contact HR.");
  const policy = await Policy.findById(policyId).lean();
  if (!policy || !visibleTo(policy, employee)) throw fail(404, "Policy not found or not available.");
  const version = currentVersionOf(policy);
  try {
    const ack = await PolicyAcknowledgement.create({ policy: policy._id, version, employee: employee._id, user: user._id, acknowledgedAt: new Date() });
    return { created: true, version, acknowledgedAt: ack.acknowledgedAt };
  } catch (error) {
    if (error.code !== 11000) throw error;
    const existing = await PolicyAcknowledgement.findOne({ policy: policy._id, version, employee: employee._id }).lean();
    return { created: false, version, acknowledgedAt: existing?.acknowledgedAt || null };
  }
};

// For the employee's list: Map(policyId -> { version, acknowledgedAt }) of
// their latest acknowledgement per policy.
export const myAcknowledgements = async (employeeId, policyIds = []) => {
  if (!employeeId || !policyIds.length) return new Map();
  const acks = await PolicyAcknowledgement.find({ employee: employeeId, policy: { $in: policyIds } }).select("policy version acknowledgedAt").lean();
  const map = new Map();
  for (const ack of acks) {
    const key = String(ack.policy);
    if (!map.has(key) || map.get(key).version < ack.version) map.set(key, { version: ack.version, acknowledgedAt: ack.acknowledgedAt });
  }
  return map;
};

// Adds acknowledged / needsAcknowledgement to each policy view. Pure.
export const withAcknowledgement = (policies, acks) =>
  policies.map((p) => {
    const ack = acks.get(String(p._id));
    const current = ack?.version === p.version;
    return { ...p, acknowledgement: current ? { version: ack.version, acknowledgedAt: ack.acknowledgedAt } : null, needsAcknowledgement: !current };
  });

// --------------------------------------------------
// Report: who in the audience has (not) acknowledged a version
// --------------------------------------------------

// Pure. employees: those in the audience; acks: for the version.
export const acknowledgementRows = (employees, acks) => {
  const byEmployee = new Map(acks.map((a) => [String(a.employee), a]));
  return employees
    .map((e) => {
      const ack = byEmployee.get(String(e._id));
      return {
        employeeId: e._id,
        employeeCode: e.employeeId || "",
        name: nameOf(e),
        department: e.department || "",
        acknowledged: Boolean(ack),
        acknowledgedAt: ack?.acknowledgedAt || null,
      };
    })
    .sort((a, b) => Number(a.acknowledged) - Number(b.acknowledged) || a.name.localeCompare(b.name));
};

// Active employees a policy is meant for.
export const audienceEmployees = async (policy) => {
  const employees = await Employee.find({ employmentStatus: { $in: ACTIVE } })
    .select("employeeId personal.firstName personal.lastName department company locationId user")
    .populate("user", "name isActive")
    .lean();
  return employees.filter((e) => audienceIncludes(policy.audience, e));
};

export const acknowledgementReport = async (policyId, { version } = {}) => {
  objectId(policyId, { label: "Policy", required: true });
  const policy = await Policy.findById(policyId).lean();
  if (!policy) throw fail(404, "Policy not found.");
  const current = currentVersionOf(policy);
  if (!current) throw fail(409, "This policy hasn't been published yet.");
  const wanted = version === undefined || version === "" ? current : Number(version);
  if (!Number.isInteger(wanted) || wanted < 1 || wanted > current) throw fail(400, `Version must be between 1 and ${current}.`);
  const [employees, acks] = await Promise.all([audienceEmployees(policy), PolicyAcknowledgement.find({ policy: policy._id, version: wanted }).select("employee acknowledgedAt").lean()]);
  const rows = acknowledgementRows(employees, acks);
  const done = rows.filter((r) => r.acknowledged).length;
  return { policy: { _id: policy._id, title: policy.title }, version: wanted, currentVersion: current, total: rows.length, acknowledged: done, pending: rows.length - done, rows };
};

export const acknowledgementCsv = (report) =>
  toCsv(
    ["Employee ID", "Name", "Department", "Version", "Acknowledged", "Acknowledged on"],
    report.rows.map((r) => [r.employeeCode, r.name, r.department, report.version, r.acknowledged ? "Yes" : "No", ymd(r.acknowledgedAt)])
  );

// --------------------------------------------------
// Notifications: published, or a new version (everyone in the audience
// with an active login, except whoever published it)
// --------------------------------------------------

export const buildPolicyNotifications = (policy, employees, { actorUserId = null } = {}) => {
  const version = currentVersionOf(policy);
  const isNew = version > 1;
  return employees
    .filter((e) => e.user && e.user.isActive !== false && String(e.user._id ?? e.user) !== String(actorUserId))
    .map((e) => ({
      recipientRole: "user",
      recipient: e.user._id ?? e.user,
      type: isNew ? "POLICY_NEW_VERSION" : "POLICY_PUBLISHED",
      title: isNew ? "Policy updated" : "New policy",
      message: isNew ? `"${policy.title}" has a new version (${version}). Please read and acknowledge it.` : `"${policy.title}" was published. Please read and acknowledge it.`,
      link: `/company-policies?policy=${policy._id}`,
    }));
};

export const notifyPolicyPublished = async (policy, actorUser) => {
  try {
    const employees = await audienceEmployees(policy);
    await notify(buildPolicyNotifications(policy, employees, { actorUserId: actorUser?._id }));
  } catch (error) {
    console.error("Policy notification failed:", error.message);
  }
};
