// Exit clearance: the checklist, DSC return, who clears what, and the
// exit check. No database access (the lifecycle part stubs the models).
import { afterEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import {
  DEFAULT_CLEARANCE_ITEMS,
  DSC_ITEM_KEY,
  assertCanSetItem,
  assertClearedForExit,
  clearanceItemsOf,
  clearanceView,
  newClearanceItems,
  normaliseClearanceItems,
} from "../src/modules/employees/services/exitClearanceRules.js";
import { applyLifecycleAction } from "../src/modules/employees/services/lifecycleService.js";
import { accessDeps } from "../src/modules/users/services/accessService.js";
import { normaliseSettings } from "../src/modules/organization/services/companySectionsService.js";
import Employee from "../src/modules/employees/models/Employee.js";
import ExitClearance from "../src/modules/employees/models/ExitClearance.js";
import CompanyDsc from "../src/modules/organization/models/CompanyDsc.js";
import Company from "../src/modules/organization/models/Company.js";

const status = (code) => (error) => error.statusCode === code;

afterEach(() => mock.restoreAll());

describe("checklist", () => {
  test("seeded with IT, Finance, Admin, Manager and HR", () => {
    assert.deepEqual(
      DEFAULT_CLEARANCE_ITEMS.map((item) => item.key),
      ["it", "finance", "admin", "manager", "hr"]
    );
    assert.deepEqual(clearanceItemsOf({}).map((item) => item.key), ["it", "finance", "admin", "manager", "hr"]);
    assert.deepEqual(clearanceItemsOf({ exitClearanceItems: [{ key: "it", label: "IT", active: false }] }), [{ key: "it", label: "IT", active: false }]);
  });

  test("a new clearance: the company's active items, then the automatic DSC item", () => {
    const items = newClearanceItems({
      exitClearanceItems: [
        { key: "it", label: "IT", active: true },
        { key: "admin", label: "Admin", active: false },
        { key: "legal", label: "Legal", active: true },
      ],
    });
    assert.deepEqual(
      items.map((item) => [item.key, item.automatic, item.status]),
      [
        ["it", false, "Pending"],
        ["legal", false, "Pending"],
        [DSC_ITEM_KEY, true, "Pending"],
      ]
    );
  });

  test("settings: add, rename, disable; never remove; dsc is reserved", () => {
    const { errors, values } = normaliseClearanceItems(
      [
        { key: "it", label: "IT and access" },
        { label: "Legal" },
        { label: "DSC" },
        { key: "finance", label: "Finance", active: false },
      ],
      DEFAULT_CLEARANCE_ITEMS
    );
    assert.deepEqual(errors, {});
    assert.deepEqual(values.slice(0, 4), [
      { key: "it", label: "IT and access", active: true },
      { key: "legal", label: "Legal", active: true },
      { key: "dsc_item", label: "DSC", active: true },
      { key: "finance", label: "Finance", active: false },
    ]);
    // Left out: kept, disabled.
    assert.deepEqual(values.slice(4).map((item) => [item.key, item.active]), [
      ["admin", false],
      ["manager", false],
      ["hr", false],
    ]);
    assert.ok(normaliseClearanceItems([{ label: "" }]).errors["exitClearanceItems.0.label"]);
    assert.ok(normaliseClearanceItems([{ label: "IT" }, { label: "it" }]).errors["exitClearanceItems.1.label"]);
    assert.ok(normaliseClearanceItems([{ key: "unknown", label: "X" }]).errors["exitClearanceItems.0.label"]);
    assert.ok(normaliseClearanceItems("IT").errors.exitClearanceItems);
  });

  test("company settings leave the checklist alone unless sent", () => {
    assert.equal("exitClearanceItems" in normaliseSettings({ workingDays: [1, 2, 3, 4, 5] }).values, false);
  });
});

describe("clearing items", () => {
  const clearance = { status: "Open", items: newClearanceItems({}) };

  test("the DSC item follows custody", () => {
    const held = [{ slotNo: "A1", custody: { status: "with_employee" } }];
    const withToken = clearanceView(clearance, held);
    const dsc = withToken.items.find((item) => item.key === DSC_ITEM_KEY);
    assert.equal(dsc.status, "Pending");
    assert.deepEqual(dsc.heldDscs, held);
    assert.equal(clearanceView(clearance, []).items.find((item) => item.key === DSC_ITEM_KEY).status, "Cleared");
    assert.equal(clearanceView(null), null);
  });

  test("complete when every item is cleared or not applicable", () => {
    const items = clearance.items.map((item) => ({ ...item, status: item.key === "hr" ? "Not applicable" : "Cleared" }));
    assert.equal(clearanceView({ ...clearance, items }, []).complete, true);
    const view = clearanceView({ ...clearance, items }, [{ slotNo: "A1" }]);
    assert.equal(view.complete, false);
    assert.deepEqual(view.pending, ["Return of DSC tokens"]);
  });

  test("HR clears any manual item; a reporting manager only the handover", () => {
    const base = { clearance, status: "Cleared", canManage: false, isManager: false };
    assert.doesNotThrow(() => assertCanSetItem({ ...base, key: "it", canManage: true }));
    assert.doesNotThrow(() => assertCanSetItem({ ...base, key: "manager", isManager: true }));
    assert.throws(() => assertCanSetItem({ ...base, key: "it", isManager: true }), status(403));
    assert.throws(() => assertCanSetItem({ ...base, key: DSC_ITEM_KEY, canManage: true }), /clears itself/);
    assert.throws(() => assertCanSetItem({ ...base, key: "nope", canManage: true }), status(404));
    assert.throws(() => assertCanSetItem({ ...base, key: "it", canManage: true, status: "Done" }), status(400));
    assert.throws(() => assertCanSetItem({ ...base, key: "it", canManage: true, status: "Not applicable" }), /doesn't apply/);
    assert.doesNotThrow(() => assertCanSetItem({ ...base, key: "it", canManage: true, status: "Not applicable", note: "No laptop issued" }));
    assert.throws(() => assertCanSetItem({ ...base, clearance: { ...clearance, status: "Completed" }, key: "it", canManage: true }), status(404));
  });
});

describe("exit check", () => {
  const pendingView = clearanceView({ status: "Open", items: newClearanceItems({}) }, []);

  test("complete: no override needed", () => {
    assert.deepEqual(assertClearedForExit({ view: { complete: true } }), { override: "" });
  });

  test("not started or incomplete: 409 naming what is pending", () => {
    assert.throws(() => assertClearedForExit({ view: null }), (error) => error.statusCode === 409 && /hasn't been started/.test(error.message));
    assert.throws(
      () => assertClearedForExit({ view: pendingView }),
      (error) => error.statusCode === 409 && /Still pending: IT: laptop/.test(error.message)
    );
  });

  test("HR overrides with a reason of 10 or more characters", () => {
    assert.throws(() => assertClearedForExit({ view: pendingView, overrideReason: "urgent" }), status(400));
    assert.deepEqual(assertClearedForExit({ view: null, overrideReason: "  Absconding, assets written off " }), {
      override: "Absconding, assets written off",
    });
  });
});

describe("lifecycle with clearance (models stubbed)", () => {
  const HR = { _id: "64b0000000000000000000a1" };
  const EMPLOYEE_ID = "64b0000000000000000000e1";
  const onNotice = {
    _id: EMPLOYEE_ID,
    user: "64b0000000000000000000a2",
    company: "64b0000000000000000000c1",
    employmentStatus: "active",
    joiningDate: new Date("2024-01-01T00:00:00Z"),
    employment: { stage: "notice_period", lastWorkingDate: "2026-01-31", exitType: "resignation", exitReason: "Moving city" },
  };
  const query = (value) => {
    const q = { select: () => q, lean: () => q, session: () => q, then: (resolve, reject) => Promise.resolve(value).then(resolve, reject) };
    return q;
  };
  const fakeSession = () =>
    mock.method(mongoose, "startSession", async () => ({ withTransaction: async (work) => work(), endSession: async () => {} }));

  test("the exit is refused while the clearance is pending", async () => {
    fakeSession();
    mock.method(Employee, "findById", () => query(onNotice));
    mock.method(ExitClearance, "findOne", () => query({ status: "Open", items: newClearanceItems({}) }));
    mock.method(CompanyDsc, "find", () => query([]));
    const update = mock.method(Employee, "findOneAndUpdate", () => query(null));
    await assert.rejects(applyLifecycleAction(EMPLOYEE_ID, { action: "exit" }, HR), (error) => error.statusCode === 409 && /Still pending/.test(error.message));
    assert.equal(update.mock.callCount(), 0, "nothing written");
  });

  test("with an override the exit goes ahead and the clearance is closed with the reason", async () => {
    fakeSession();
    mock.method(Employee, "findById", () => query(onNotice));
    mock.method(ExitClearance, "findOne", () => query(null));
    mock.method(CompanyDsc, "find", () => query([]));
    const update = mock.method(Employee, "findOneAndUpdate", () =>
      query({ ...onNotice, employmentStatus: "inactive", employment: { ...onNotice.employment, stage: "exited" } })
    );
    const close = mock.method(ExitClearance, "updateOne", async () => ({ matchedCount: 0 }));
    const { default: User } = await import("../src/modules/users/models/User.js");
    mock.method(User, "updateOne", async () => ({}));
    // Not the last role.manage holder (nobody holds it here).
    mock.method(accessDeps, "holdersOf", async () => []);

    const view = await applyLifecycleAction(EMPLOYEE_ID, { action: "exit", clearanceOverride: "Absconding, assets written off" }, HR);
    assert.equal(view.stage, "exited");
    const [, change] = update.mock.calls[0].arguments;
    assert.match(change.$push["employment.history"].reason, /Clearance skipped: Absconding, assets written off$/);
    assert.equal(close.mock.calls[0].arguments[1].$set.status, "Completed");
    assert.equal(close.mock.calls[0].arguments[1].$set.overrideReason, "Absconding, assets written off");
  });

  test("starting notice opens a clearance from the company's checklist", async () => {
    fakeSession();
    const confirmed = { ...onNotice, employment: { stage: "confirmed" } };
    mock.method(Employee, "findById", () => query(confirmed));
    mock.method(Employee, "findOneAndUpdate", () => query({ ...confirmed, employment: { stage: "notice_period" } }));
    mock.method(ExitClearance, "findOne", () => query(null));
    mock.method(Company, "findById", () => query({ exitClearanceItems: [{ key: "it", label: "IT", active: true }] }));
    const create = mock.method(ExitClearance, "create", async (docs) => docs);

    await applyLifecycleAction(EMPLOYEE_ID, { action: "start_notice", lastWorkingDate: "2027-01-31", reason: "Resigned" }, HR);
    const [[doc]] = create.mock.calls[0].arguments;
    assert.deepEqual(doc.items.map((item) => item.key), ["it", DSC_ITEM_KEY]);
    assert.equal(String(doc.employee), EMPLOYEE_ID);
  });
});
