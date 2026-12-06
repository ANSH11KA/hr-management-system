// DSCs of the signatories: row rules, the company's own portal names,
// custody transitions and their notifications, secret encryption, and the
// permissions. No database access.
import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";

import {
  buildDscNotifications,
  custodyTransition,
  dscPortalOptionsOf,
  legacyDscOf,
  normaliseDsc,
  normaliseDscPortals,
  publicDsc,
} from "../src/modules/organization/services/companyDscService.js";
import { decryptDscSecret, dscSecretsConfigured, encryptDscSecret } from "../src/shared/utils/dscSecret.js";
import { DEFAULT_ROLE_PERMISSIONS, NOT_GRANTED_BY_DEFAULT, PERMISSION_CODES } from "../src/modules/users/permissionDefaults.js";
import { DSC_NOTIFICATION_TYPES } from "../src/modules/notifications/models/Notification.js";

const id = () => crypto.randomBytes(12).toString("hex");

const validRow = (extra = {}) => ({
  type: "class3_combo",
  certificateNo: "abc123",
  issuedOn: "2025-01-01",
  validTill: "2027-01-01",
  slotNo: "a-1",
  portals: ["mca", "gst"],
  ...extra,
});

describe("normaliseDsc", () => {
  test("a valid row: upper-cased slot and certificate, no errors", () => {
    const { row, errors } = normaliseDsc(validRow());
    assert.deepEqual(errors, {});
    assert.equal(row.slotNo, "A-1");
    assert.equal(row.certificateNo, "ABC123");
    assert.deepEqual(row.portals, ["mca", "gst"]);
    assert.deepEqual(row.secrets, {});
  });

  test("type and slot are required", () => {
    const { errors } = normaliseDsc(validRow({ type: "", slotNo: "" }));
    assert.ok(errors.type);
    assert.ok(errors.slotNo);
  });

  test("valid till must be after the issue date", () => {
    const { errors } = normaliseDsc(validRow({ issuedOn: "2026-01-01", validTill: "2026-01-01" }));
    assert.match(errors.validTill, /after/);
  });

  test("unknown portal refused; a company portal key is accepted when known", () => {
    assert.ok(normaliseDsc(validRow({ portals: ["custom_tally"] })).errors.portals);
    const keys = new Set(["mca", "custom_tally"]);
    assert.deepEqual(normaliseDsc(validRow({ portals: ["custom_tally"] }), { portalKeys: keys }).errors, {});
  });

  test("secrets: a value is kept, blank is ignored, over 200 characters refused", () => {
    const { row, errors } = normaliseDsc(validRow({ tokenPassword: "p@ss", ekycPin: "", downloadKey: "x".repeat(201) }));
    assert.deepEqual(row.secrets, { tokenPassword: "p@ss" });
    assert.ok(errors.downloadKey);
  });
});

describe("normaliseDscPortals", () => {
  test("new names get a custom_ key; keys never change on rename", () => {
    const first = normaliseDscPortals([{ label: "Tally Prime" }]);
    assert.deepEqual(first.errors, {});
    assert.deepEqual(first.values, [{ key: "custom_tally_prime", label: "Tally Prime" }]);

    const renamed = normaliseDscPortals([{ key: "custom_tally_prime", label: "Tally" }], first.values);
    assert.deepEqual(renamed.values, [{ key: "custom_tally_prime", label: "Tally" }]);
  });

  test("duplicates and built-in names are refused", () => {
    assert.ok(normaliseDscPortals([{ label: "GST" }]).errors["dscPortalOptions.0.label"]);
    assert.ok(normaliseDscPortals([{ label: "ICEGATE" }, { label: "icegate" }]).errors["dscPortalOptions.1.label"]);
  });

  test("a name still used on a DSC can't be removed", () => {
    const current = [{ key: "custom_icegate", label: "ICEGATE" }];
    const result = normaliseDscPortals([], current, new Set(["custom_icegate"]));
    assert.match(result.errors.dscPortalOptions, /ICEGATE/);
    assert.deepEqual(result.values, current);
    assert.deepEqual(normaliseDscPortals([], current, new Set()).values, []);
  });

  test("an unknown key is refused", () => {
    assert.ok(normaliseDscPortals([{ key: "custom_x", label: "X" }]).errors["dscPortalOptions.0.label"]);
  });

  test("options list: built-in first, then the company's", () => {
    const options = dscPortalOptionsOf({ dscPortalOptions: [{ key: "custom_x", label: "X" }] });
    assert.deepEqual(options.map((o) => o.key), ["mca", "income_tax", "gst", "epfo", "custom_x"]);
    assert.equal(options.at(-1).builtIn, false);
  });
});

describe("custodyTransition", () => {
  const hr = { userId: id() };
  const employee = { _id: id(), name: "Asha Rao" };
  const asEmployee = { userId: id(), employeeId: employee._id };
  const box = { slotNo: "A1", custody: { status: "in_box" } };

  const step = (dsc, action, actor, extra = {}) => custodyTransition({ action, dsc, actor, ...extra });
  const statusOf = (error) => error.statusCode;

  test("issue -> accept -> return -> accept return, with the log", () => {
    const issued = step(box, "issue", hr, { employee });
    assert.equal(issued.custody.status, "issue_pending");
    assert.equal(issued.custody.pendingTo, employee._id);
    assert.equal(issued.entry.action, "issued");
    assert.equal(issued.entry.to, "Asha Rao");

    const accepted = step({ slotNo: "A1", custody: issued.custody }, "accept_issue", asEmployee, { names: { pendingTo: "Asha Rao" } });
    assert.equal(accepted.custody.status, "with_employee");
    assert.equal(accepted.custody.holder, employee._id);
    assert.equal(accepted.entry.acceptedBy, asEmployee.userId);

    const returned = step({ slotNo: "A1", custody: accepted.custody }, "request_return", asEmployee);
    assert.equal(returned.custody.status, "return_pending");
    assert.equal(returned.custody.holder, employee._id);

    const back = step({ slotNo: "A1", custody: returned.custody }, "accept_return", hr);
    assert.equal(back.custody.status, "in_box");
    assert.equal(back.custody.holder, null);
    assert.equal(back.entry.acceptedBy, hr.userId);
  });

  test("decline and cancel put it back in the box", () => {
    const pending = { slotNo: "A1", custody: { status: "issue_pending", pendingTo: employee._id } };
    assert.equal(step(pending, "decline_issue", asEmployee).custody.status, "in_box");
    assert.equal(step(pending, "cancel_issue", hr).custody.status, "in_box");
  });

  test("only the employee it was issued to can accept it", () => {
    const pending = { slotNo: "A1", custody: { status: "issue_pending", pendingTo: id() } };
    assert.throws(() => step(pending, "accept_issue", asEmployee), (error) => statusOf(error) === 403);
    assert.throws(() => step(pending, "decline_issue", asEmployee), (error) => statusOf(error) === 403);
  });

  test("only the holder can return it", () => {
    const held = { slotNo: "A1", custody: { status: "with_employee", holder: id() } };
    assert.throws(() => step(held, "request_return", asEmployee), (error) => statusOf(error) === 403);
  });

  test("actions out of order are refused with 409", () => {
    assert.throws(() => step(box, "accept_issue", asEmployee), (error) => statusOf(error) === 409);
    assert.throws(() => step(box, "accept_return", hr), (error) => statusOf(error) === 409);
    const held = { slotNo: "A1", custody: { status: "with_employee", holder: employee._id } };
    assert.throws(() => step(held, "issue", hr, { employee }), (error) => statusOf(error) === 409);
  });

  test("issue needs an employee; unknown action is 400", () => {
    assert.throws(() => step(box, "issue", hr), (error) => statusOf(error) === 400);
    assert.throws(() => step(box, "lend", hr), (error) => statusOf(error) === 400);
  });
});

describe("buildDscNotifications", () => {
  const dsc = { slotNo: "A1", certificateNo: "C1", company: id() };
  const employeeUserId = id();
  const hrUserId = id();

  test("issue tells the employee; accept tells HR", () => {
    const [issued] = buildDscNotifications({ action: "issue", dsc, employeeUserId, actorUserId: hrUserId });
    assert.equal(issued.recipientRole, "user");
    assert.equal(issued.recipient, employeeUserId);
    assert.equal(issued.type, "DSC_ISSUED");
    assert.equal(issued.link, "/my-dscs");

    const [accepted] = buildDscNotifications({ action: "accept_issue", dsc, employeeName: "Asha", employeeUserId, actorUserId: employeeUserId });
    assert.equal(accepted.recipientRole, "hr");
    assert.equal(accepted.type, "DSC_ISSUE_ACCEPTED");
  });

  test("every type built is a known notification type", () => {
    for (const action of ["issue", "cancel_issue", "accept_issue", "decline_issue", "request_return", "accept_return"]) {
      for (const notification of buildDscNotifications({ action, dsc, employeeUserId, actorUserId: hrUserId })) {
        assert.ok(DSC_NOTIFICATION_TYPES.includes(notification.type), notification.type);
      }
    }
  });

  test("nobody is told about their own action", () => {
    assert.deepEqual(buildDscNotifications({ action: "issue", dsc, employeeUserId, actorUserId: employeeUserId }), []);
  });
});

describe("what the client sees", () => {
  test("publicDsc carries flags, never a secret", () => {
    const out = publicDsc({
      _id: id(),
      slotNo: "A1",
      tokenPasswordEncrypted: "aa:bb:cc",
      ekycPinEncrypted: "",
      downloadKeyEncrypted: "aa:bb:cc",
      custody: { status: "in_box" },
    });
    assert.equal(out.hasTokenPassword, true);
    assert.equal(out.hasEkycPin, false);
    assert.equal(out.hasDownloadKey, true);
    assert.ok(!JSON.stringify(out).includes("aa:bb:cc"));
  });

  test("an older single DSC on the signatory is shown as a row to carry over", () => {
    assert.equal(legacyDscOf({ name: "X" }), null);
    const legacy = legacyDscOf({ dscType: "class3_signing", dscCertificateNo: "C9", dscPortals: ["mca"] });
    assert.equal(legacy.legacy, true);
    assert.equal(legacy.slotNo, "");
    assert.deepEqual(legacy.portals, ["mca"]);
  });
});

describe("DSC secret encryption", () => {
  const saved = process.env.DSC_SECRET_KEY;
  before(() => {
    process.env.DSC_SECRET_KEY = crypto.randomBytes(32).toString("base64");
  });
  after(() => {
    if (saved === undefined) delete process.env.DSC_SECRET_KEY;
    else process.env.DSC_SECRET_KEY = saved;
  });

  test("round trip; a different key or tampering fails loudly", () => {
    const stored = encryptDscSecret("12345678");
    assert.notEqual(stored, "12345678");
    assert.equal(decryptDscSecret(stored), "12345678");

    const [iv, tag, data] = stored.split(":");
    const flipped = `${iv}:${tag}:${data.slice(0, -2)}${data.endsWith("00") ? "11" : "00"}`;
    assert.throws(() => decryptDscSecret(flipped));

    process.env.DSC_SECRET_KEY = crypto.randomBytes(32).toString("base64");
    assert.throws(() => decryptDscSecret(stored));
  });

  test("without a key: not configured, and storing refuses with 503", () => {
    delete process.env.DSC_SECRET_KEY;
    assert.equal(dscSecretsConfigured(), false);
    assert.throws(() => encryptDscSecret("x"), (error) => error.statusCode === 503);
    process.env.DSC_SECRET_KEY = Buffer.alloc(16).toString("base64");
    assert.equal(dscSecretsConfigured(), false);
  });
});

describe("DSC permissions and routes", () => {
  test("dsc.secret.read: in the catalogue, nobody has it by default", () => {
    assert.ok(PERMISSION_CODES.includes("dsc.secret.read"));
    assert.ok(NOT_GRANTED_BY_DEFAULT.includes("dsc.secret.read"));
    for (const role of ["hr", "manager", "employee"]) assert.ok(!DEFAULT_ROLE_PERMISSIONS[role].includes("dsc.secret.read"), role);
  });

  test("dsc.own.manage: every default role (HR users are employees too)", () => {
    for (const role of ["hr", "manager", "employee"]) assert.ok(DEFAULT_ROLE_PERMISSIONS[role].includes("dsc.own.manage"), role);
  });

  test("the reveal route requires dsc.secret.read; My DSCs routes use dsc.own.manage", () => {
    const source = fs.readFileSync(new URL("../src/routes/index.js", import.meta.url), "utf8");
    const reveal = source.slice(source.indexOf('"/organization/companies/:id/dscs/:dscId/reveal"'), source.indexOf("companyProfile.revealDscSecret"));
    assert.match(reveal, /requirePermission\("dsc\.secret\.read"\)/);
    for (const route of ['r.get("/dscs/me"', 'r.post("/dscs/:dscId/accept"', 'r.post("/dscs/:dscId/decline"', 'r.post("/dscs/:dscId/return"']) {
      const line = source.split("\n").find((l) => l.includes(route));
      assert.ok(line && line.includes("ownDscs") && line.includes("requireEmployeeProfile"), route);
    }
  });
});
