// Company policies: categories, Draft -> Published -> Archived, versions,
// audience, history, older records still readable.
import { afterEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import mongoose from "mongoose";
import { setFileStoreForTests } from "../src/shared/storage/fileStore.js";
import { createMemoryFileStore } from "./helpers/memoryFileStore.js";

import Policy from "../src/modules/policies/models/Policy.js";
import {
  POLICY_CATEGORIES,
  assertCategory,
  assertEditable,
  assertTransition,
  audienceIncludes,
  currentVersionOf,
  displayStatus,
  inEffect,
  policyView,
} from "../src/modules/policies/services/policyRules.js";
import * as service from "../src/modules/policies/services/policyService.js";
import { routeSource } from "./helpers/routeSource.js";

const oid = () => new mongoose.Types.ObjectId();
const user = { _id: oid() };
const chain = (value) => {
  const q = {};
  for (const m of ["select", "populate", "sort", "limit", "lean"]) q[m] = () => q;
  q.then = (resolve, reject) => Promise.resolve(value).then(resolve, reject);
  return q;
};

afterEach(() => mock.restoreAll());

describe("policy rules", () => {
  test("the agreed categories; legacy ones only kept, never chosen", () => {
    assert.deepEqual([...POLICY_CATEGORIES], ["Attendance", "Leave", "WFH", "Code of Conduct", "Handbook", "Holiday", "Probation", "Payroll", "Exit", "Other"]);
    assert.equal(assertCategory("WFH"), "WFH");
    assert.equal(assertCategory("HR Policies", { current: "HR Policies" }), "HR Policies");
    assert.throws(() => assertCategory("HR Policies", { current: "Leave" }), (e) => e.statusCode === 400);
  });

  test("Draft -> Published -> Archived; nothing leaves Archived; Inactive counts as Archived", () => {
    assert.equal(assertTransition({ status: "Draft" }, "publish"), "Published");
    assert.equal(assertTransition({ status: "Published" }, "new_version"), "Published");
    assert.equal(assertTransition({ status: "Published" }, "archive"), "Archived");
    assert.throws(() => assertTransition({ status: "Published" }, "publish"), (e) => e.statusCode === 409);
    assert.throws(() => assertTransition({ status: "Inactive" }, "archive"), /already archived/);
    assert.equal(displayStatus("Inactive"), "Archived");
  });

  test("a published policy's text changes only through a new version", () => {
    assert.doesNotThrow(() => assertEditable({ status: "Published" }, ["title", "audience"]));
    assert.throws(() => assertEditable({ status: "Published" }, ["content"]), /new version/);
    assert.throws(() => assertEditable({ status: "Published" }, [], { hasFile: true }), /new version/);
    assert.throws(() => assertEditable({ status: "Archived" }, ["title"]), /archived/);
    assert.doesNotThrow(() => assertEditable({ status: "Draft" }, ["content", "effectiveDate"], { hasFile: true }));
  });

  test("older published policies count as version 1", () => {
    assert.equal(currentVersionOf({ status: "Published", publishedAt: new Date() }), 1);
    assert.equal(currentVersionOf({ status: "Draft" }), 0);
    assert.equal(currentVersionOf({ status: "Published", version: 3 }), 3);
    const view = policyView({ status: "Inactive", publishedAt: new Date(), history: [{ action: "x" }] });
    assert.equal(view.status, "Archived");
    assert.equal(view.version, 1);
    assert.equal(view.history, undefined);
  });

  test("audience: empty is everyone; each list must match; no employee record sees only 'everyone'", () => {
    const [c1, c2, loc] = [oid(), oid(), oid()];
    const employee = { company: c1, department: "Engineering", locationId: loc };
    assert.equal(audienceIncludes({}, employee), true);
    assert.equal(audienceIncludes({}, null), true);
    assert.equal(audienceIncludes({ companies: [c1] }, employee), true);
    assert.equal(audienceIncludes({ companies: [c2] }, employee), false);
    assert.equal(audienceIncludes({ companies: [c1], departments: ["engineering "] }, employee), true);
    assert.equal(audienceIncludes({ companies: [c1], departments: ["Sales"] }, employee), false);
    assert.equal(audienceIncludes({ locations: [loc] }, employee), true);
    assert.equal(audienceIncludes({ locations: [oid()] }, employee), false);
    assert.equal(audienceIncludes({ companies: [c1] }, null), false);
  });

  test("in effect: published and the effective date reached", () => {
    const today = new Date("2026-12-07T10:00:00+05:30");
    assert.equal(inEffect({ status: "Published", effectiveDate: null }, today), true);
    assert.equal(inEffect({ status: "Published", effectiveDate: new Date("2026-12-08T00:00:00+05:30") }, today), false);
    assert.equal(inEffect({ status: "Draft" }, today), false);
  });
});

describe("policy service", () => {
  // Real documents (validated by the model), saved through a stub.
  const stubSave = () => mock.method(Policy.prototype, "save", async function () {
    await this.validate();
    return this;
  });

  test("create a draft; publishing makes version 1 with a snapshot and history", async () => {
    stubSave();
    const draft = await service.createPolicy({ title: "Remote work", content: "Up to 2 days a week.", category: "WFH" }, null, user);
    assert.equal(draft.status, "Draft");
    assert.equal(draft.history[0].action, "created");
    mock.method(Policy, "findById", async () => draft);
    const published = await service.publishPolicy(String(draft._id), { changeNote: "Launch" }, user);
    assert.equal(published.status, "Published");
    assert.equal(published.version, 1);
    assert.equal(published.versions[0].content, "Up to 2 days a week.");
    assert.deepEqual(published.history.map((h) => h.action), ["created", "published"]);
  });

  test("a new version needs a note and a real change; it keeps the earlier one", async () => {
    stubSave();
    const policy = await service.createPolicy({ title: "Leave", content: "12 days.", category: "Leave", status: "Published" }, null, user);
    mock.method(Policy, "findById", async () => policy);
    await assert.rejects(service.publishNewVersion(String(policy._id), { content: "15 days." }, null, user), /What changed is required/);
    await assert.rejects(service.publishNewVersion(String(policy._id), { changeNote: "Nothing", content: "12 days." }, null, user), /needs new text/);
    const v2 = await service.publishNewVersion(String(policy._id), { changeNote: "More days", content: "15 days." }, null, user);
    assert.equal(v2.version, 2);
    assert.deepEqual(v2.versions.map((v) => [v.version, v.content]), [[1, "12 days."], [2, "15 days."]]);
    assert.equal(v2.history.at(-1).action, "new_version");
  });

  test("editing a published policy: audience in place (in the history), content refused", async () => {
    stubSave();
    const policy = await service.createPolicy({ title: "Conduct", content: "Be kind.", category: "Code of Conduct", status: "Published" }, null, user);
    mock.method(Policy, "findById", async () => policy);
    await assert.rejects(service.updatePolicy(String(policy._id), { content: "Be very kind." }, null, user), (e) => e.statusCode === 409);
    const company = String(oid());
    const edited = await service.updatePolicy(String(policy._id), { audience: JSON.stringify({ companies: [company] }) }, null, user);
    assert.deepEqual(edited.audience.companies.map(String), [company]);
    assert.match(edited.history.at(-1).note, /without a new version: audience/);
    await assert.rejects(service.updatePolicy(String(policy._id), { status: "Draft" }, null, user), /can't go back to draft/);
    const archived = await service.updatePolicy(String(policy._id), { status: "Inactive" }, null, user);
    assert.equal(archived.status, "Archived");
    await assert.rejects(service.updatePolicy(String(policy._id), { title: "New" }, null, user), /archived/);
  });

  test("new and edited policies can't use a legacy category; a bad audience is refused", async () => {
    stubSave();
    await assert.rejects(service.createPolicy({ title: "Old", content: "x", category: "HR Policies" }, null, user), (e) => e.statusCode === 400);
    await assert.rejects(service.createPolicy({ title: "Old", content: "x", audience: "{not json" }, null, user), /valid JSON/);
    await assert.rejects(service.createPolicy({ title: "Empty" }, null, user), /content or upload a PDF/);
  });

  test("employees see published policies in effect that are meant for them", async () => {
    const [c1, c2] = [oid(), oid()];
    const yesterday = new Date(Date.now() - 86400000);
    const tomorrow = new Date(Date.now() + 86400000);
    mock.method(Policy, "find", () =>
      chain([
        { _id: oid(), title: "All", status: "Published", publishedAt: yesterday },
        { _id: oid(), title: "Mine", status: "Published", publishedAt: yesterday, audience: { companies: [c1] } },
        { _id: oid(), title: "Other company", status: "Published", publishedAt: yesterday, audience: { companies: [c2] } },
        { _id: oid(), title: "Not yet", status: "Published", publishedAt: yesterday, effectiveDate: tomorrow },
      ])
    );
    const mine = await service.listPolicies({ manager: false, publishedOnly: true, employee: { company: c1 } });
    assert.deepEqual(mine.map((p) => p.title), ["All", "Mine"]);
    assert.ok(mine.every((p) => p.history === undefined));
    const noRecord = await service.listPolicies({ manager: false, publishedOnly: true, employee: null });
    assert.deepEqual(noRecord.map((p) => p.title), ["All"]);
  });

  test("an uploaded file must really be a PDF (its first bytes); a fake one is removed", async () => {
    const store = createMemoryFileStore();
    setFileStoreForTests(store);
    try {
      store.put("policies", "fake.pdf", "not a pdf");
      await assert.rejects(
        service.assertPdf({ filename: "fake.pdf", storageArea: "policies", head: Buffer.from("not a pdf") }),
        /Invalid PDF/
      );
      assert.equal(await store.exists("policies", "fake.pdf"), false);
      await assert.rejects(service.assertPdf({ filename: "none.pdf", storageArea: "policies" }), /Invalid PDF/);
      store.put("policies", "real.pdf", "%PDF-1.4\n");
      await service.assertPdf({ filename: "real.pdf", storageArea: "policies", head: Buffer.from("%PDF-1.4\n") });
      assert.equal(await store.exists("policies", "real.pdf"), true);
    } finally {
      setFileStoreForTests(null);
    }
  });

  test("routes: manage actions need policy.manage; uploads go through the factory", () => {
    const routes = routeSource();
    assert.match(routes, /const policyUpload = createUpload\(\{ subdir: POLICY_UPLOAD_DIR, allowedTypes: \["application\/pdf"\]/);
    for (const r of ['r.post("/policies/:id/publish", protect, managePolicies', 'r.post("/policies/:id/versions", protect, managePolicies, policyUpload', 'r.patch("/policies/:id/archive", protect, managePolicies']) {
      assert.ok(routes.includes(r), r);
    }
    assert.equal(fs.existsSync(new URL("../src/middleware/policyUpload.js", import.meta.url)), false);
  });
});
