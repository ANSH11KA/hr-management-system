import mongoose from "mongoose";

import Employee from "../models/Employee.js";
import User from "../../users/models/User.js";
import { todayStr } from "../../../shared/utils/time.js";
import { lifecycleView, planLifecycleAction } from "./lifecycleRules.js";

// HR lifecycle actions (rules in lifecycleRules.js). An action and its
// effect on the login (exit deactivates it) are written together.

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

const isId = (value) => mongoose.isValidObjectId(value) && String(value).length === 24;

const FIELDS = "employmentStatus joiningDate employment user";

const asPlain = (employee) => ({
  ...employee,
  joiningDate: employee.joiningDate ? todayStr(new Date(employee.joiningDate)) : null,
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
      const employee = await Employee.findById(id).select(FIELDS).session(session).lean();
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

      const updated = await Employee.findOneAndUpdate(
        // Guards against two HR users acting at once.
        { _id: employee._id, employmentStatus: employee.employmentStatus, "employment.stage": employee.employment?.stage ?? null },
        { $set: set, $push: { "employment.history": history, ...push } },
        { returnDocument: "after", session, runValidators: true, projection: FIELDS }
      ).lean();
      if (!updated) throw httpError(409, "The employee changed meanwhile. Reload and try again.");

      if (userActive !== undefined) {
        await User.updateOne({ _id: employee.user }, { $set: { isActive: userActive } }, { session });
      }

      view = lifecycleView(asPlain(updated));
    });
  } finally {
    await session.endSession();
  }
  return view;
};
