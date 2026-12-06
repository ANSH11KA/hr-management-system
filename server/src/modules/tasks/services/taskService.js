
import Task from "../models/Task.js";

export const createTask = async ({
  title,
  description,
  departments,
  designations,
  createdBy,
}) => {
  return Task.create({
    title,
    description,
    departments,
    designations,
    createdBy,
  });
};

export const listTasks = async ({ role, employee }) => {
  const filter = { isActive: true };

  if (role === "employee" || role === "manager") {
    if (!employee) {
      return null;
    }

    filter.$and = [
      {
        $or: [
          { departments: { $size: 0 } },
          { departments: employee.department },
        ],
      },
      {
        $or: [
          { designations: { $size: 0 } },
          { designations: employee.designation || "" },
        ],
      },
    ];
  }

  return Task.find(filter)
    .sort({ title: 1 })
    .select("title description departments designations");
};

export const updateTask = async (taskId, updates) => {
  return Task.findByIdAndUpdate(
    taskId,
    { $set: updates },
    { returnDocument: "after", runValidators: true }
  );
};

export const deactivateTask = async (taskId) => {
  return Task.findByIdAndUpdate(
    taskId,
    { $set: { isActive: false } },
    { returnDocument: "after" }
  );
};
