// Onboarding writes User and Employee in one transaction; the Employee
// address keeps locality, district and a second line. No database access:
// the session and models are fakes, and Mongoose casts documents without
// a connection.
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import Employee from "../src/modules/employees/models/Employee.js";
import { createEmployeeWithAccount } from "../src/modules/employees/services/onboarding.js";

// A fake transaction: writes are staged and only kept if the callback
// succeeds, like a real one.
const fakeDb = () => {
  const committed = { users: [], employees: [] };
  let staged = null;
  let ended = false;
  const session = {
    withTransaction: async (fn) => {
      staged = { users: [], employees: [] };
      try {
        await fn();
        committed.users.push(...staged.users);
        committed.employees.push(...staged.employees);
      } finally {
        staged = null;
      }
    },
    endSession: async () => {
      ended = true;
    },
  };
  const model = (bucket, { failWith = null } = {}) => ({
    create: async (docs, options) => {
      assert.ok(Array.isArray(docs), "create with an array, so the session option applies");
      assert.equal(options?.session, session, "written through the session");
      if (failWith) throw failWith;
      const created = docs.map((doc, index) => ({ ...doc, _id: `${bucket}-${staged[bucket].length + index}` }));
      staged[bucket].push(...created);
      return created;
    },
  });
  return { committed, session, model, isEnded: () => ended };
};

// Role documents by code; findOne must be read through the session.
const fakeRoles = (db, byCode) => ({
  findOne: async (filter, projection, options) => {
    assert.equal(options?.session, db.session, "read through the session");
    return byCode[filter.code] ? { _id: byCode[filter.code] } : null;
  },
});

describe("createEmployeeWithAccount", () => {
  test("links the new user to the Role document of their role", async () => {
    const db = fakeDb();
    const result = await createEmployeeWithAccount(
      { userData: { email: "a@b.c", role: "employee" }, employeeData: { employeeId: "E1" } },
      {
        startSession: async () => db.session,
        UserModel: db.model("users"),
        EmployeeModel: db.model("employees"),
        RoleModel: fakeRoles(db, { employee: "role-employee", manager: "role-manager" }),
      }
    );
    assert.deepEqual(result.user.roles, ["role-employee"]);
    assert.equal(result.user.role, "employee", "the legacy role string is kept");
  });

  test("a manager gets the manager role; an existing link isn't doubled", async () => {
    const db = fakeDb();
    const result = await createEmployeeWithAccount(
      { userData: { email: "m@b.c", role: "manager", roles: ["role-manager"] }, employeeData: { employeeId: "M1" } },
      { startSession: async () => db.session, UserModel: db.model("users"), EmployeeModel: db.model("employees"), RoleModel: fakeRoles(db, { manager: "role-manager" }) }
    );
    assert.deepEqual(result.user.roles, ["role-manager"]);
  });

  test("no Role document yet: created without a link (the role's defaults apply)", async () => {
    const db = fakeDb();
    const result = await createEmployeeWithAccount(
      { userData: { email: "a@b.c", role: "employee" }, employeeData: { employeeId: "E1" } },
      { startSession: async () => db.session, UserModel: db.model("users"), EmployeeModel: db.model("employees"), RoleModel: fakeRoles(db, {}) }
    );
    assert.deepEqual(result.user.roles, []);
    assert.equal(db.committed.users.length, 1);
  });

  test("Create employee passes the role it decided (never hr from the request)", async () => {
    const fs = await import("node:fs");
    const source = fs.readFileSync(new URL("../src/modules/employees/controllers/employee.js", import.meta.url), "utf8");
    assert.match(source, /USER_ROLES\.includes\(role\) && role !== "hr"/);
    assert.match(source, /createEmployeeWithAccount\(\{\s*userData: \{[\s\S]*?role: accountRole,/);
  });

  test("creates both, linking the employee to the new user", async () => {
    const db = fakeDb();
    const result = await createEmployeeWithAccount(
      { userData: { email: "a@b.c" }, employeeData: { employeeId: "E1" } },
      { startSession: async () => db.session, UserModel: db.model("users"), EmployeeModel: db.model("employees") }
    );
    assert.equal(result.employee.user, result.user._id);
    assert.equal(db.committed.users.length, 1);
    assert.equal(db.committed.employees.length, 1);
    assert.ok(db.isEnded());
  });

  test("a failing employee leaves no user behind, and the error reaches the caller", async () => {
    const db = fakeDb();
    const duplicate = Object.assign(new Error("E11000 duplicate key"), { code: 11000 });
    await assert.rejects(
      createEmployeeWithAccount(
        { userData: { email: "a@b.c" }, employeeData: { employeeId: "E1" } },
        {
          startSession: async () => db.session,
          UserModel: db.model("users"),
          EmployeeModel: db.model("employees", { failWith: duplicate }),
        }
      ),
      (error) => error === duplicate
    );
    assert.equal(db.committed.users.length, 0);
    assert.equal(db.committed.employees.length, 0);
    assert.ok(db.isEnded(), "session ended on failure too");
  });
});

describe("Employee address", () => {
  test("keeps locality, district and address line 2", () => {
    const address = {
      addressLine: "12 MG Road",
      addressLine2: "Near the clock tower",
      locality: "Ashok Nagar",
      city: "Bengaluru",
      district: "Bengaluru Urban",
      state: "Karnataka",
      country: "India",
      pincode: "560001",
    };
    const employee = new Employee({ contact: { currentAddress: address, permanentAddress: address } });
    for (const which of ["currentAddress", "permanentAddress"]) {
      const saved = employee.contact[which].toObject();
      for (const [key, value] of Object.entries(address)) assert.equal(saved[key], value, `${which}.${key}`);
    }
  });

  test("checks the new fields' lengths", () => {
    const employee = new Employee({ contact: { currentAddress: { locality: "x".repeat(101), district: "y".repeat(101) } } });
    const error = employee.validateSync();
    assert.ok(error.errors["contact.currentAddress.locality"]);
    assert.ok(error.errors["contact.currentAddress.district"]);
  });
});
