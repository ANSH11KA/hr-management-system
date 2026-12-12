// Role matrix (Day 7 step 2): every API route requested by HR, a manager,
// an employee, an employee with one extra permission (a custom role) and
// no token, through the real router and the real guards (protect,
// requirePermission, requireAnyPermission, authorize, profile checks).
// Each handler is replaced by a stub that answers 200 "reached", so only
// the guards run. The database is replaced by in-memory personas: the user
// lookup in protect, the employee profile and the Role documents (as
// production has them after init:permissions). No database, no network.
//
// The expected result of each route comes from its chain
// (test/helpers/roleMatrix.js); docs/ROLE_MATRIX.md shows the table
// (node scripts-dev/roleMatrix.mjs).
import { after, before, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";

import User from "../src/modules/users/models/User.js";
import Employee from "../src/modules/employees/models/Employee.js";
import Role from "../src/modules/users/models/Role.js";
import Permission from "../src/modules/users/models/Permission.js";
import { routeTable } from "./helpers/routeTable.js";
import { CUSTOM_EXTRA, PERSONAS, ROLES, codesOf, expectedResult } from "./helpers/roleMatrix.js";

const SECRET = "role-matrix-test-secret";
process.env.JWT_SECRET = SECRET;

// ---------- in-memory personas ----------
const roleDocs = Object.fromEntries(
  Object.entries(ROLES).map(([key, role]) => [key, { _id: new mongoose.Types.ObjectId(), code: role.code, isActive: true, permissions: role.permissions.map((code) => ({ code })) }])
);
const people = new Map(
  PERSONAS.filter((p) => !p.anonymous).map((p) => {
    const userId = new mongoose.Types.ObjectId();
    const user = {
      _id: userId,
      role: p.role,
      roles: p.roles.map((code) => ({ _id: roleDocs[code]._id, code, isActive: true })),
      isActive: true,
      directPermissions: [],
      deniedPermissions: [],
    };
    const employee = p.employee ? { _id: new mongoose.Types.ObjectId(), user: userId } : null;
    return [String(userId), { persona: p, user, employee }];
  })
);
const tokenOf = (persona) => {
  for (const [id, entry] of people) if (entry.persona.key === persona.key) return jwt.sign({ id }, SECRET, { expiresIn: "10m" });
  return null;
};

// Only the lookups the guards make. Anything else that reached the
// database would mean a guard does more than expected: fail loudly.
const thenable = (value) => ({ populate: () => thenable(value), select: () => thenable(value), lean: () => thenable(value), then: (ok, ko) => Promise.resolve(value).then(ok, ko) });
mock.method(User, "findById", (id) => thenable(people.get(String(id))?.user ?? null));
mock.method(Employee, "findOne", (filter) => thenable(people.get(String(filter?.user))?.employee ?? null));
mock.method(Role, "aggregate", async (pipeline) => {
  const or = pipeline[0].$match.$or;
  const ids = (or.find((c) => c._id)?._id.$in || []).map(String);
  const legacy = or.find((c) => c.code)?.code;
  return Object.values(roleDocs).filter((r) => ids.includes(String(r._id)) || r.code === legacy);
});
mock.method(Permission, "find", () => thenable([]));

// ---------- the app: real router, stub handlers ----------
const { default: router } = await import("../src/routes/index.js");
const stubHandlers = (stack) => {
  for (const layer of stack) {
    if (layer.route) {
      const last = layer.route.stack.at(-1);
      last.handle = function reached(req, res) {
        res.status(200).json({ reached: true });
      };
    } else if (layer.handle?.stack) {
      stubHandlers(layer.handle.stack);
    }
  }
};
stubHandlers(router.stack);

const rows = (await routeTable()).filter((r) => r.method !== "USE");
const PARAM = new mongoose.Types.ObjectId().toString();
const urlFor = (path) => path.replace(/:[A-Za-z]+/g, PARAM);

let server;
let base;
before(async () => {
  const app = express();
  app.use("/api", router);
  app.use((req, res) => res.status(404).json({ message: "no route" }));
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => new Promise((resolve) => server.close(resolve)));

// A route can be shadowed by an earlier one with the same shape (e.g. GET
// /x/:id before GET /x/report); request the literal path, and only compare
// when this route is the one that answers.
const actualResult = async (row, persona) => {
  const token = tokenOf(persona);
  const res = await fetch(`${base}${urlFor(row.path)}`, {
    method: row.method,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const body = await res.json().catch(() => ({}));
  if (res.status === 200 && body.reached) return "pass";
  return res.status;
};

describe("role matrix", () => {
  test("every route gives each persona the result its guards define", async () => {
    const wrong = [];
    for (const row of rows) {
      for (const persona of PERSONAS) {
        const expected = expectedResult(row.chain, persona);
        const actual = await actualResult(row, persona);
        if (actual !== expected) wrong.push(`${row.method} ${row.path} as ${persona.label}: expected ${expected}, got ${actual}`);
      }
    }
    assert.deepEqual(wrong, []);
  });

  // The plan's access table (docs/DAY7_PLAN.md, B), as rules on the matrix.
  const passes = (persona, filter) => rows.filter(filter).filter((row) => expectedResult(row.chain, persona) === "pass").map((r) => `${r.method} ${r.path}`);
  const persona = (key) => PERSONAS.find((p) => p.key === key);
  const payroll = (r) => /^\/(payroll|payslips)(\/|$)/.test(r.path);

  test("payroll: nobody by default, HR included; employees and managers see only their own payslips", () => {
    const own = ["GET /payroll/me", "GET /payslips/me", "GET /payslips/me/:entryId/pdf"];
    assert.deepEqual(passes(persona("hr"), payroll).filter((r) => !own.includes(r)), []);
    assert.deepEqual(passes(persona("manager"), payroll).filter((r) => !own.includes(r)), []);
    assert.deepEqual(passes(persona("employee"), payroll).filter((r) => !own.includes(r)), []);
  });

  test("own salary and payslips: HR, managers and employees with an employee profile", () => {
    const own = ["GET /payroll/me", "GET /payslips/me", "GET /payslips/me/:entryId/pdf"];
    for (const key of ["hr", "manager", "employee"]) assert.deepEqual(passes(persona(key), (r) => own.includes(`${r.method} ${r.path}`)).sort(), [...own].sort(), key);
  });

  test("organisation: employees and managers can't change it", () => {
    const write = (r) => r.path.startsWith("/organization/") && r.method !== "GET";
    for (const key of ["manager", "employee"]) assert.deepEqual(passes(persona(key), write), [], key);
  });

  test("the custom role gets exactly the routes of its extra permission on top of an employee's", () => {
    const extra = rows
      .filter((r) => expectedResult(r.chain, persona("custom")) === "pass" && expectedResult(r.chain, persona("employee")) !== "pass")
      .map((r) => `${r.method} ${r.path}`);
    assert.ok(extra.length > 0);
    assert.ok(extra.every((r) => r.includes("/organization/departments")), extra.join("; "));
    assert.ok(codesOf(persona("custom")).includes(CUSTOM_EXTRA));
  });

  test("no token: only the public routes answer", () => {
    assert.deepEqual(passes(persona("none"), () => true).sort(), [
      "GET /auth/invite/:token",
      "POST /auth/invite/:token",
      "POST /auth/login",
      "POST /auth/manager-login",
      "POST /auth/password-reset/confirm",
      "POST /auth/password-reset/request",
    ]);
  });
});
