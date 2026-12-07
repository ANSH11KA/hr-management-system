// In-memory Role / RoleAudit / AccessAudit / Permission / User for the
// access-control service tests (no database). Supports the filters those
// services use: equality, $in, $ne, $or, and array fields matching a value.
import { mock } from "node:test";
import mongoose from "mongoose";

import Role from "../../src/modules/users/models/Role.js";
import RoleAudit from "../../src/modules/users/models/RoleAudit.js";
import AccessAudit from "../../src/modules/users/models/AccessAudit.js";
import Permission from "../../src/modules/users/models/Permission.js";
import User from "../../src/modules/users/models/User.js";
import { PERMISSION_CODES } from "../../src/modules/users/permissionDefaults.js";
import { accessDeps } from "../../src/modules/users/services/accessService.js";

let counter = 0;
export const oid = () => new mongoose.Types.ObjectId().toString();

const same = (a, b) => String(a?._id ?? a) === String(b?._id ?? b);
const valueMatches = (value, cond) => {
  if (cond && typeof cond === "object" && !Array.isArray(cond) && !mongoose.isValidObjectId(cond)) {
    if ("$in" in cond) return cond.$in.some((c) => (Array.isArray(value) ? value.some((v) => same(v, c)) : same(value, c)));
    if ("$ne" in cond) return Array.isArray(value) ? !value.some((v) => same(v, cond.$ne)) : !same(value, cond.$ne);
  }
  if (Array.isArray(value)) return value.some((v) => same(v, cond));
  return same(value, cond) || value === cond;
};
export const matches = (doc, filter = {}) =>
  Object.entries(filter).every(([key, cond]) => (key === "$or" ? cond.some((f) => matches(doc, f)) : valueMatches(doc[key], cond)));

const copy = (doc) => (doc ? structuredClone({ ...doc, _id: String(doc._id) }) : doc);
const query = (result) => {
  const q = {
    session: () => q,
    lean: () => q,
    sort: () => q,
    select: () => q,
    collation: () => q,
    limit: () => q,
    populate: () => q,
    then: (ok, bad) => Promise.resolve(typeof result === "function" ? result() : result).then(ok, bad),
  };
  return q;
};

export const makeStore = () => {
  const store = {
    permissions: PERMISSION_CODES.map((code) => ({ _id: oid(), code, isActive: true })),
    roles: [],
    users: [],
    roleAudits: [],
    accessAudits: [],
    notified: [],
    holders: {},
  };
  store.permId = (code) => store.permissions.find((p) => p.code === code)._id;
  store.addRole = (code, codes, extra = {}) => {
    const role = { _id: oid(), code, name: extra.name || code.toUpperCase(), description: "", permissions: codes.map(store.permId), isSystem: false, isActive: true, ...extra };
    store.roles.push(role);
    return role;
  };
  store.addUser = (email, extra = {}) => {
    const user = { _id: oid(), name: email.split("@")[0], email, role: "employee", roles: [], directPermissions: [], deniedPermissions: [], isActive: true, ...extra };
    store.users.push(user);
    return user;
  };

  mock.method(mongoose, "startSession", async () => ({ withTransaction: async (work) => work(), endSession: async () => {} }));
  mock.method(Permission, "find", () => query(() => store.permissions.map(copy)));
  mock.method(Role, "find", (filter) => query(() => store.roles.filter((r) => matches(r, filter)).map(copy)));
  mock.method(Role, "findById", (id) => query(() => copy(store.roles.find((r) => same(r._id, id)))));
  mock.method(Role, "findOne", (filter) => query(() => copy(store.roles.find((r) => matches(r, filter)))));
  mock.method(Role, "create", async ([doc]) => {
    const role = { _id: oid(), ...doc };
    store.roles.push(role);
    return [{ ...role, toObject: () => copy(role) }];
  });
  mock.method(Role, "findOneAndUpdate", (filter, update) =>
    query(() => {
      const role = store.roles.find((r) => matches(r, filter));
      if (!role) return null;
      Object.assign(role, update.$set || {});
      return copy(role);
    })
  );
  mock.method(RoleAudit, "create", async ([entry]) => {
    store.roleAudits.push(entry);
    return [entry];
  });
  mock.method(AccessAudit, "create", async ([entry]) => {
    store.accessAudits.push(entry);
    return [entry];
  });
  mock.method(User, "find", (filter) => query(() => store.users.filter((u) => matches(u, filter)).map(copy)));
  mock.method(User, "findById", (id) => query(() => copy(store.users.find((u) => same(u._id, id)))));
  mock.method(User, "findOne", (filter) => query(() => copy(store.users.find((u) => matches(u, filter)))));
  mock.method(User, "findOneAndUpdate", (filter, update) =>
    query(() => {
      const user = store.users.find((u) => matches(u, filter));
      if (!user) return null;
      Object.assign(user, update.$set || {});
      return copy(user);
    })
  );
  mock.method(accessDeps, "holdersOf", async (code) => store.holders[code] || []);
  mock.method(accessDeps, "notify", async (list) => {
    store.notified.push(...list);
    return list;
  });
  counter += 1;
  return store;
};
