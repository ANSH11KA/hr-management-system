// How a task's breakdown steps are returned: the names of who added,
// last changed and reviewed each step, and the linked help request with
// its status and helper. Used wherever a task is sent to the client.

const helperPerson = {
  path: "helper",
  select: "employeeId personal.firstName personal.lastName user",
  populate: { path: "user", select: "name" },
};

export const BREAKDOWN_POPULATE = Object.freeze([
  { path: "breakdown.createdBy", select: "name" },
  { path: "breakdown.updatedBy", select: "name" },
  { path: "breakdown.managerRemarkBy", select: "name" },
  { path: "breakdown.helpRequest", select: "status helper reason createdAt", populate: helperPerson },
]);

// query.populate(...) for a Mongoose query.
export const withBreakdown = (query) => query.populate([...BREAKDOWN_POPULATE]);
