import mongoose from "mongoose";

import Employee from "../models/Employee.js";
import User from "../../users/models/User.js";

// Onboarding writes the login (User) and the profile (Employee) in one
// transaction: either both exist afterwards or neither does. Before, a
// failure between the two writes was undone by deleting the user again,
// which a crash or a failed delete could skip, leaving a login with no
// profile.
//
// userData / employeeData: the documents to create; employeeData.user is
// set from the new user. deps: for tests.
export const createEmployeeWithAccount = async (
  { userData, employeeData },
  { startSession = () => mongoose.startSession(), UserModel = User, EmployeeModel = Employee } = {}
) => {
  const session = await startSession();
  let created = null;
  try {
    // withTransaction retries the callback on transient errors, so it
    // must only write through the session.
    await session.withTransaction(async () => {
      const [user] = await UserModel.create([userData], { session });
      const [employee] = await EmployeeModel.create([{ ...employeeData, user: user._id }], { session });
      created = { user, employee };
    });
  } finally {
    await session.endSession();
  }
  return created;
};
