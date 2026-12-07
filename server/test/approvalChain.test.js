// Leave approval chain: settings. No database access.
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import { LEVEL_KINDS, MAX_LEVELS, describeChain, normaliseApprovalChain } from "../src/modules/leave/services/approvalChainRules.js";
import LeavePolicySetting from "../src/modules/leave/models/LeavePolicySetting.js";

const FINANCE = "64b0000000000000000000f1";
const ROLES = new Map([[FINANCE, "Finance head"]]);

describe("approval chain settings", () => {
  test("empty is the default (today's one-step review)", () => {
    assert.deepEqual(normaliseApprovalChain([], ROLES), { errors: {}, values: [] });
    assert.equal(describeChain([]), "Reporting manager (HR when there is none)");
    assert.deepEqual(new LeavePolicySetting({}).toObject().approvalChain, []);
  });

  test("levels in order, labelled; a role level names its role", () => {
    const { errors, values } = normaliseApprovalChain(
      [{ kind: "reporting_manager" }, { kind: "functional_manager" }, { kind: "role", role: FINANCE }, { kind: "hr" }],
      ROLES
    );
    assert.deepEqual(errors, {});
    assert.deepEqual(values, [
      { kind: "reporting_manager", role: null, label: "Reporting manager" },
      { kind: "functional_manager", role: null, label: "Functional manager" },
      { kind: "role", role: FINANCE, label: "Finance head" },
      { kind: "hr", role: null, label: "HR" },
    ]);
    assert.equal(describeChain(values), "Reporting manager → Functional manager → Finance head → HR");
  });

  test("refused: unknown kinds or roles, repeats, too many, not a list", () => {
    assert.ok(normaliseApprovalChain([{ kind: "ceo" }], ROLES).errors["approvalChain.0"]);
    assert.ok(normaliseApprovalChain([{ kind: "role" }], ROLES).errors["approvalChain.0"]);
    assert.ok(normaliseApprovalChain([{ kind: "role", role: "64b0000000000000000000f9" }], ROLES).errors["approvalChain.0"]);
    assert.ok(normaliseApprovalChain([{ kind: "hr" }, { kind: "hr" }], ROLES).errors["approvalChain.1"]);
    const many = Array.from({ length: MAX_LEVELS + 1 }, () => ({ kind: "hr" }));
    assert.match(normaliseApprovalChain(many, ROLES).errors.approvalChain, /At most 5/);
    assert.ok(normaliseApprovalChain("hr", ROLES).errors.approvalChain);
  });

  test("the model accepts every kind", () => {
    for (const kind of LEVEL_KINDS) {
      const setting = new LeavePolicySetting({ approvalChain: [{ kind }] });
      assert.equal(setting.validateSync(), undefined, kind);
    }
  });
});
