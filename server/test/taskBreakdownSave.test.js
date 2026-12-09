// Hotfix: saving a task's breakdown steps must store them
// (PUT /task-assignments/:id/breakdown, saveBreakdown). Since 5f269b2 the
// handler answered "saved" without writing the steps. Stubbed models, no
// database.
import { afterEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import { saveBreakdown } from "../src/modules/tasks/controllers/taskAssignment.js";
import TaskAssignment from "../src/modules/tasks/models/TaskAssignment.js";

const id = () => new mongoose.Types.ObjectId();

const run = (handler, req) =>
  new Promise((resolve) => {
    const res = {
      statusCode: 200,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        resolve({ status: this.statusCode, body });
        return this;
      },
    };
    handler(req, res, (error) => resolve({ status: error.status || 500, body: { message: error.message } }));
  });

const employee = { _id: id() };
const task = (saveImpl) => ({
  _id: id(),
  assignedTo: employee._id,
  status: "In Progress",
  breakdown: [],
  activityHistory: [],
  saved: 0,
  async save() {
    this.saved += 1;
    if (saveImpl) await saveImpl();
    return this;
  },
});

const steps = [
  { title: "Collect the data", date: "2026-12-08", startTime: "10:00", endTime: "11:00", status: "Completed" },
  { title: "Write the report", date: "2026-12-08", startTime: "11:00", endTime: "12:30" },
];

const req = (doc) => ({ params: { id: String(doc._id) }, employee, user: { _id: id() }, body: { steps } });

describe("saving a task's breakdown steps", () => {
  afterEach(() => mock.restoreAll());

  test("the steps are stored on the task and sent back", async () => {
    const doc = task();
    mock.method(TaskAssignment, "findOne", async () => doc);
    const out = await run(saveBreakdown, req(doc));
    assert.equal(out.status, 200, out.body.message);
    assert.equal(doc.saved, 1);
    assert.deepEqual(doc.breakdown.map((step) => step.title), ["Collect the data", "Write the report"]);
    assert.deepEqual(out.body.breakdown.map((step) => step.title), ["Collect the data", "Write the report"]);
  });

  test("a failed save never answers with success", async () => {
    const doc = task(async () => {
      throw new Error("write failed");
    });
    mock.method(TaskAssignment, "findOne", async () => doc);
    const out = await run(saveBreakdown, req(doc));
    assert.notEqual(out.status, 200);
    assert.ok(!/saved successfully/i.test(out.body.message || ""));
  });
});
