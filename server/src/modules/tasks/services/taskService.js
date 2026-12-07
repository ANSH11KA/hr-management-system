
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

// task.manage sees every active template; anyone else those for their
// department and designation (and needs an employee profile).
export const listTasks = async ({ canManage, employee }) => {
  const filter = { isActive: true };

  if (!canManage) {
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
