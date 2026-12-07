import mongoose from "mongoose";

import LeaveType from "../models/LeaveType.js";
import LeaveAudit from "../models/LeaveAudit.js";
import { DEFAULT_LEAVE_TYPES, mergeWithDefaults, validateLeaveTypeUpdate } from "./leaveTypeRules.js";

// Leave types: the defaults are seeded on first use (no script needed) and
// never overwrite HR's edits.

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

const plain = (item) => ({ ...item, accrual: { ...item.accrual }, carryForward: { ...item.carryForward } });

let seeded = null;

// Insert any default type whose code has no document. Once per process.
export const ensureDefaultLeaveTypes = () => {
  if (!seeded) {
    seeded = Promise.all(
      DEFAULT_LEAVE_TYPES.map((item) =>
        LeaveType.updateOne({ code: item.code }, { $setOnInsert: plain(item) }, { upsert: true }).catch((error) => {
          // Another request inserted it first.
          if (error.code !== 11000) throw error;
        })
      )
    ).catch((error) => {
      seeded = null;
      throw error;
    });
  }
  return seeded;
};

// Map(code -> type), every type (active or not), defaults filled in.
export const getLeaveTypes = async (session = null) => {
  await ensureDefaultLeaveTypes();
  const types = await LeaveType.find().session(session).lean();
  return mergeWithDefaults(types);
};

export const listLeaveTypes = async () => [...(await getLeaveTypes()).values()];

// PUT /leave-types/:code (HR). Audited.
export const updateLeaveType = async (code, body, user) => {
  const set = validateLeaveTypeUpdate(body);
  await ensureDefaultLeaveTypes();
  const session = await mongoose.startSession();
  let updated;
  try {
    await session.withTransaction(async () => {
      const before = await LeaveType.findOne({ code: String(code || "").toUpperCase() }).session(session).lean();
      if (!before) throw httpError(404, "Leave type not found.");
      updated = await LeaveType.findByIdAndUpdate(
        before._id,
        { $set: { ...set, updatedBy: user._id } },
        { returnDocument: "after", runValidators: true, session }
      ).lean();
      await LeaveAudit.create(
        [
          {
            action: "leave_type_updated",
            performedBy: user._id,
            leaveType: before.code,
            details: { changes: set, before: Object.fromEntries(Object.keys(set).map((path) => [path, path.split(".").reduce((value, key) => value?.[key], before) ?? null])) },
          },
        ],
        { session }
      );
    });
  } finally {
    await session.endSession();
  }
  return updated;
};
