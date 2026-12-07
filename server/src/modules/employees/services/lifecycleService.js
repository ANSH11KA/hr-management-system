import mongoose from "mongoose";
import { assertCanDeactivateUser } from "../../users/services/userAccessService.js";

import Employee from "../models/Employee.js";
import User from "../../users/models/User.js";
import { todayStr } from "../../../shared/utils/time.js";
import { lifecycleView, planLifecycleAction } from "./lifecycleRules.js";
import { assertClearedForExit } from "./exitClearanceRules.js";
import { cancelClearance, clearanceForExit, completeClearance, startClearance } from "./exitClearanceService.js";

// HR lifecycle actions (rules in lifecycleRules.js). An action and its
// effect on the login (exit deactivates it) and on the exit clearance
// (opened with the notice, cancelled with it, closed by the exit; the
// exit needs it complete or an override reason) are written together.

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

const isId = (value) => mongoose.isValidObjectId(value) && String(value).length === 24;

const FIELDS = "employmentStatus joiningDate originalJoiningDate employment user";

const asPlain = (employee) => ({
  ...employee,
  joiningDate: employee.joiningDate ? todayStr(new Date(employee.joiningDate)) : null,
  originalJoiningDate: employee.originalJoiningDate ? todayStr(new Date(employee.originalJoiningDate)) : null,
});

// GET /employees/:id/lifecycle
export const getLifecycle = async (id) => {
  if (!isId(id)) throw httpError(400, "Invalid employee ID.");
  const employee = await Employee.findById(id).select(FIELDS).lean();
  if (!employee) throw httpError(404, "Employee not found.");
  return lifecycleView(asPlain(employee));
};

// POST /employees/:id/lifecycle { action, ... }
export const applyLifecycleAction = async (id, body, actingUser) => {
  if (!isId(id)) throw httpError(400, "Invalid employee ID.");

  const session = await mongoose.startSession();
  let view;
  try {
    await session.withTransaction(async () => {
      const employee = await Employee.findById(id).select(`${FIELDS} company`).session(session).lean();
      if (!employee) throw httpError(404, "Employee not found.");
      if (String(employee.user) === String(actingUser._id)) {
        throw httpError(400, "You can't change your own employment lifecycle.");
      }

      const { set, history, userActive, push = {} } = planLifecycleAction({
        employee: asPlain(employee),
        body,
        today: todayStr(),
        userId: actingUser._id,
      });

      // The exit needs a complete clearance, or HR's reason for skipping it.
      let override = "";
      if (body.action === "exit") {
        ({ override } = assertClearedForExit({
          view: await clearanceForExit(employee._id, session),
          overrideReason: body.clearanceOverride,
        }));
        if (override) history.reason = `${history.reason ? `${history.reason}. ` : ""}Clearance skipped: ${override}`.slice(0, 1000);
      }

      const updated = await Employee.findOneAndUpdate(
        // Guards against two HR users acting at once.
        { _id: employee._id, employmentStatus: employee.employmentStatus, "employment.stage": employee.employment?.stage ?? null },
        { $set: set, $push: { "employment.history": history, ...push } },
        { returnDocument: "after", session, runValidators: true, projection: FIELDS }
      ).lean();
      if (!updated) throw httpError(409, "The employee changed meanwhile. Reload and try again.");

      if (userActive !== undefined) {
        // The last user able to manage roles can't be switched off.
        if (userActive === false) await assertCanDeactivateUser(employee.user);
        await User.updateOne({ _id: employee.user }, { $set: { isActive: userActive } }, { session });
      }

      // Exit clearance follows the notice.
      if (body.action === "start_notice") await startClearance({ employee, userId: actingUser._id, session });
      if (body.action === "withdraw_notice") await cancelClearance({ employeeId: employee._id, userId: actingUser._id, session });
      if (body.action === "exit") {
        await completeClearance({ employeeId: employee._id, userId: actingUser._id, overrideReason: override, session });
      }

      view = lifecycleView(asPlain(updated));
    });
  } finally {
    await session.endSession();
  }
  return view;
};
