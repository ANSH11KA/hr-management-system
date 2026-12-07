// Policy acknowledgements per version, the who-hasn't-acknowledged report
// (and CSV) and notifications when a policy is published.
import { afterEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import mongoose from "mongoose";

import Employee from "../src/modules/employees/models/Employee.js";
import Policy from "../src/modules/policies/models/Policy.js";
import PolicyAcknowledgement from "../src/modules/policies/models/PolicyAcknowledgement.js";
import * as acks from "../src/modules/policies/services/policyAcknowledgements.js";

const oid = () => new mongoose.Types.ObjectId();
const chain = (value) => {
  const q = {};
  for (const m of ["select", "populate", "sort", "limit", "lean"]) q[m] = () => q;
  q.then = (resolve, reject) => Promise.resolve(value).then(resolve, reject);
  return q;
};
const yesterday = () => new Date(Date.now() - 86400000);

afterEach(() => mock.restoreAll());

describe("acknowledging a policy", () => {
  const employee = { _id: oid(), company: oid() };
  const user = { _id: oid() };

  test("records the current version once; again returns the first date", async () => {
    const policy = { _id: oid(), title: "Leave", status: "Published", version: 2, publishedAt: yesterday() };
    mock.method(Policy, "findById", () => chain(policy));
    const first = new Date("2026-12-01T05:00:00Z");
    const created = [];
    mock.method(PolicyAcknowledgement, "create", async (doc) => {
      if (created.length) throw Object.assign(new Error("dup"), { code: 11000 });
      created.push(doc);
      return { ...doc, acknowledgedAt: first };
    });
    mock.method(PolicyAcknowledgement, "findOne", () => chain({ acknowledgedAt: first }));
    const one = await acks.acknowledgePolicy(String(policy._id), { employee, user });
    assert.deepEqual([one.created, one.version], [true, 2]);
    assert.equal(String(created[0].employee), String(employee._id));
    const two = await acks.acknowledgePolicy(String(policy._id), { employee, user });
    assert.deepEqual([two.created, two.acknowledgedAt], [false, first]);
  });

  test("only a policy in effect and meant for the employee; needs an employee record", async () => {
    mock.method(Policy, "findById", () => chain({ _id: oid(), status: "Published", publishedAt: yesterday(), audience: { companies: [oid()] } }));
    await assert.rejects(acks.acknowledgePolicy(String(oid()), { employee, user }), (e) => e.statusCode === 404);
    mock.method(Policy, "findById", () => chain({ _id: oid(), status: "Draft" }));
    await assert.rejects(acks.acknowledgePolicy(String(oid()), { employee, user }), (e) => e.statusCode === 404);
    await assert.rejects(acks.acknowledgePolicy(String(oid()), { employee: null, user }), (e) => e.statusCode === 403);
  });

  test("a new version needs a new acknowledgement", () => {
    const [p1, p2] = [oid(), oid()];
    const mine = new Map([[String(p1), { version: 1, acknowledgedAt: new Date() }], [String(p2), { version: 2, acknowledgedAt: new Date() }]]);
    const out = acks.withAcknowledgement([{ _id: p1, version: 2 }, { _id: p2, version: 2 }, { _id: oid(), version: 1 }], mine);
    assert.deepEqual(out.map((p) => p.needsAcknowledgement), [true, false, true]);
    assert.equal(out[1].acknowledgement.version, 2);
  });
});

describe("who hasn't acknowledged", () => {
  const [c1, c2] = [oid(), oid()];
  const people = [
    { _id: oid(), employeeId: "E1", personal: { firstName: "Asha" }, department: "Sales", company: c1 },
    { _id: oid(), employeeId: "E2", personal: { firstName: "Bala" }, department: "Ops", company: c1 },
    { _id: oid(), employeeId: "E3", personal: { firstName: "Chen" }, department: "Ops", company: c2 },
  ];

  test("only the audience; pending first; the version asked for; CSV", async () => {
    const policy = { _id: oid(), title: "Code", status: "Published", version: 2, audience: { companies: [c1] } };
    mock.method(Policy, "findById", () => chain(policy));
    let employeeFilter;
    mock.method(Employee, "find", (filter) => {
      employeeFilter = filter;
      return chain(people);
    });
    let ackFilter;
    mock.method(PolicyAcknowledgement, "find", (filter) => {
      ackFilter = filter;
      return chain([{ employee: people[0]._id, acknowledgedAt: new Date("2026-12-03T06:00:00Z") }]);
    });
    const report = await acks.acknowledgementReport(String(policy._id), {});
    assert.deepEqual(employeeFilter.employmentStatus, { $in: ["active", "probation"] });
    assert.equal(ackFilter.version, 2);
    assert.deepEqual([report.total, report.acknowledged, report.pending], [2, 1, 1]);
    assert.deepEqual(report.rows.map((r) => [r.employeeCode, r.acknowledged]), [["E2", false], ["E1", true]]);
    const csv = acks.acknowledgementCsv(report).replace(/^﻿/, "").trim().split("\r\n");
    assert.equal(csv[0], "Employee ID,Name,Department,Version,Acknowledged,Acknowledged on");
    assert.deepEqual(csv.slice(1), ["E2,Bala,Ops,2,No,", "E1,Asha,Sales,2,Yes,2026-12-03"]);

    await acks.acknowledgementReport(String(policy._id), { version: "1" });
    assert.equal(ackFilter.version, 1);
    await assert.rejects(acks.acknowledgementReport(String(policy._id), { version: "3" }), /between 1 and 2/);
  });

  test("a draft has no report", async () => {
    mock.method(Policy, "findById", () => chain({ _id: oid(), status: "Draft" }));
    await assert.rejects(acks.acknowledgementReport(String(oid()), {}), (e) => e.statusCode === 409);
  });
});

describe("notifications on publishing", () => {
  test("everyone in the audience with an active login, not the publisher", () => {
    const actor = oid();
    const list = acks.buildPolicyNotifications({ _id: oid(), title: "Leave", status: "Published", version: 1 }, [
      { user: { _id: oid(), isActive: true } },
      { user: { _id: actor, isActive: true } },
      { user: { _id: oid(), isActive: false } },
      { user: null },
    ], { actorUserId: actor });
    assert.equal(list.length, 1);
    assert.equal(list[0].type, "POLICY_PUBLISHED");
    assert.match(list[0].link, /^\/company-policies\?policy=/);
    const v2 = acks.buildPolicyNotifications({ _id: oid(), title: "Leave", status: "Published", version: 2 }, [{ user: { _id: oid() } }]);
    assert.equal(v2[0].type, "POLICY_NEW_VERSION");
    assert.match(v2[0].message, /new version \(2\)/);
  });

  test("routes: acknowledging needs an employee profile; the report is HR's", () => {
    const routes = fs.readFileSync(new URL("../src/routes/index.js", import.meta.url), "utf8");
    assert.ok(routes.includes('r.post("/policies/:id/acknowledge", protect, requirePermission("policy.read"), requireEmployeeProfile, policy.acknowledgePolicy);'));
    assert.ok(routes.includes('r.get("/policies/:id/acknowledgements", protect, managePolicies, policy.acknowledgementReport);'));
  });
});
