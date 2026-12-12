// setUserEmail.js, createFirstHr.js and setUserActive.js (modules/users/services/accountAdmin.js):
// plans, the apply steps against in-memory fakes, and static checks of the
// two scripts (same production pattern as the others, no password or code).
import { after, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

process.env.JWT_SECRET ||= "test-secret";
const {
  accountDeps,
  applyActiveChange,
  applyEmailChange,
  applyFirstHr,
  loadActiveChange,
  parseActiveArgs,
  planActiveChange,
  emailChangedMessage,
  loadEmailChange,
  loadFirstHr,
  normaliseEmail,
  parseFirstHrArgs,
  planEmailChange,
  planFirstHr,
} = await import("../src/modules/users/services/accountAdmin.js");
const { setEmailCommand } = await import("../src/modules/users/services/placeholderEmail.js");
const { ACCOUNT_ACTIONS } = await import("../src/modules/auth/models/AccountAudit.js");

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8");
const NOW = new Date("2026-12-11T06:00:00Z");
const original = { ...accountDeps };
after(() => Object.assign(accountDeps, original));

const hrUser = { _id: "u1", name: "Demo HR", email: "hr@demo.com", role: "hr", isActive: true, mustSetPassword: false };

describe("setUserEmail: the plan", () => {
  it("trims and compares emails without case, as sign-in does", () => {
    assert.equal(normaliseEmail("  Asha.Rao@Nestnbest.IN "), "asha.rao@nestnbest.in");
    const plan = planEmailChange({ user: hrUser, newEmail: "  Asha.Rao@Nestnbest.IN " });
    assert.equal(plan.newEmail, "asha.rao@nestnbest.in");
    assert.match(planEmailChange({ user: hrUser, newEmail: " HR@DEMO.COM" }).error, /same as the current one/);
  });

  it("refuses a placeholder, a non-email, an email taken by another account and an unknown account", () => {
    assert.match(planEmailChange({ user: hrUser, newEmail: "boss@example.com" }).error, /placeholder/);
    assert.match(planEmailChange({ user: hrUser, newEmail: "not-an-email" }).error, /isn't an email/);
    assert.match(planEmailChange({ user: hrUser, newEmail: "a@nestnbest.in", takenBy: { _id: "u2" } }).error, /already the sign-in email of another/);
    assert.match(planEmailChange({ user: null, newEmail: "a@nestnbest.in" }).error, /No account/);
  });

  it("works for every role", () => {
    for (const role of ["hr", "manager", "employee"]) assert.ok(!planEmailChange({ user: { ...hrUser, role }, newEmail: "a@nestnbest.in" }).error);
  });

  it("shows both emails when the profile keeps a copy; changes it only when it equals the old sign-in email", () => {
    const same = planEmailChange({ user: hrUser, profile: { employeeId: "EMP001", contact: { personalEmail: "HR@demo.com" } }, newEmail: "a@nestnbest.in" });
    assert.equal(same.profileUpdate, true);
    assert.match(same.lines.join("\n"), /EMP001; personal email hr@demo\.com: changes too/);
    const other = planEmailChange({ user: hrUser, profile: { employeeId: "EMP001", contact: { personalEmail: "asha@gmail.com" } }, newEmail: "a@nestnbest.in" });
    assert.equal(other.profileUpdate, false);
    assert.match(other.lines.join("\n"), /asha@gmail\.com: stays as it is/);
    assert.match(planEmailChange({ user: hrUser, profile: null, newEmail: "a@nestnbest.in" }).lines.join("\n"), /no employee profile/);
  });

  it("says what happens to an unused invite link, and that sessions end", () => {
    const invited = { ...hrUser, mustSetPassword: true, inviteExpiresAt: new Date(NOW.getTime() + 3600e3) };
    const text = planEmailChange({ user: invited, newEmail: "a@nestnbest.in", now: NOW }).lines.join("\n");
    assert.match(text, /unused link .* is cancelled; HR makes a new one/);
    assert.match(text, /every current session of this account ends/);
    const expired = planEmailChange({ user: { ...invited, inviteExpiresAt: new Date(NOW.getTime() - 1) }, newEmail: "a@nestnbest.in", now: NOW });
    assert.match(expired.lines.join("\n"), /link has expired/);
  });

  it("sends the notice only with SMTP and never to a placeholder address", () => {
    const smtp = { kind: "smtp", reason: "" };
    assert.equal(planEmailChange({ user: hrUser, newEmail: "a@nestnbest.in", mail: smtp }).notice.send, false, "old address is a placeholder");
    const real = { ...hrUser, email: "asha@gmail.com" };
    assert.equal(planEmailChange({ user: real, newEmail: "a@nestnbest.in", mail: smtp }).notice.send, true);
    const log = planEmailChange({ user: real, newEmail: "a@nestnbest.in", mail: { kind: "log", reason: "x" } });
    assert.equal(log.notice.send, false);
    assert.match(log.notice.why, /email isn't set up/);
  });

  it("the notice names the old address in full and masks the new one", () => {
    const m = emailChangedMessage({ oldEmail: "asha@gmail.com", newEmail: "asha.rao@nestnbest.in", origin: "https://x" });
    assert.match(m.text, /from asha@gmail\.com to a\*\*\*@nestnbest\.in/);
    assert.doesNotMatch(m.text, /password|code/i);
  });
});

describe("setUserEmail: applying it", () => {
  let users;
  let profiles;
  let audits;
  let sent;
  beforeEach(() => {
    users = [{ ...hrUser, email: "asha@gmail.com", inviteTokenHash: "i", inviteExpiresAt: new Date(), resetCodeHash: "r", resetExpiresAt: new Date(), resetAttempts: 3 }];
    profiles = [{ user: "u1", employeeId: "EMP001", contact: { personalEmail: "asha@gmail.com" } }];
    audits = [];
    sent = [];
    Object.assign(accountDeps, {
      now: () => NOW,
      findUserByEmail: async (email) => users.find((u) => u.email === email) || null,
      findProfile: async (id) => profiles.find((p) => p.user === id) || null,
      updateUser: async (filter, update) => {
        const u = users.find((x) => x._id === filter._id && x.email === filter.email);
        if (!u) return null;
        Object.assign(u, update.$set);
        for (const k of Object.keys(update.$unset)) delete u[k];
        return u;
      },
      updateProfile: async (filter, update) => {
        const p = profiles.find((x) => x.user === filter.user && x.contact.personalEmail === filter["contact.personalEmail"]);
        if (p) p.contact.personalEmail = update.$set["contact.personalEmail"];
        return { modifiedCount: p ? 1 : 0 };
      },
      audit: async (entry) => audits.push(entry),
      mailChoice: () => ({ kind: "smtp", reason: "" }),
      sendMail: async (message) => sent.push(message),
    });
  });

  it("changes the email, ends sessions, cancels invite and reset data, updates the profile copy, notifies and audits", async () => {
    const plan = await loadEmailChange({ currentEmail: " ASHA@gmail.com", newEmail: "Asha.Rao@NestNBest.in" });
    const lines = await applyEmailChange(plan, { database: "hrms_smoke", account: "dev" });
    const u = users[0];
    assert.equal(u.email, "asha.rao@nestnbest.in");
    assert.equal(u.passwordChangedAt, NOW, "every older session ends");
    for (const k of ["inviteTokenHash", "inviteExpiresAt", "resetCodeHash", "resetExpiresAt"]) assert.equal(k in u, false, k);
    assert.equal(u.resetAttempts, 0);
    assert.equal(profiles[0].contact.personalEmail, "asha.rao@nestnbest.in");
    assert.deepEqual(sent.map((m) => m.to), ["asha@gmail.com"]);
    assert.equal(audits.length, 1);
    assert.deepEqual(
      { action: audits[0].action, oldEmail: audits[0].oldEmail, newEmail: audits[0].newEmail, via: audits[0].via, database: audits[0].database, channel: audits[0].channel },
      { action: "email_changed", oldEmail: "asha@gmail.com", newEmail: "asha.rao@nestnbest.in", via: "script", database: "hrms_smoke", channel: "email" }
    );
    assert.match(lines.join("\n"), /personal email changed too/);
    assert.doesNotMatch(JSON.stringify(audits) + lines.join(""), /password(?!ChangedAt)|resetCode|hash/i);
  });

  it("changes nothing if the account's email changed since the plan", async () => {
    const plan = await loadEmailChange({ currentEmail: "asha@gmail.com", newEmail: "a@nestnbest.in" });
    users[0].email = "someone@else.in";
    await assert.rejects(applyEmailChange(plan), /Nothing was changed/);
    assert.equal(audits.length, 0);
    assert.equal(sent.length, 0);
  });

  it("a duplicate email at write time is refused cleanly", async () => {
    const plan = await loadEmailChange({ currentEmail: "asha@gmail.com", newEmail: "a@nestnbest.in" });
    accountDeps.updateUser = async () => {
      throw Object.assign(new Error("E11000"), { code: 11000 });
    };
    await assert.rejects(applyEmailChange(plan), /taken by another account just now/);
  });

  it("a failed notice doesn't undo the change; it is still audited", async () => {
    accountDeps.sendMail = async () => {
      throw new Error("smtp down");
    };
    const plan = await loadEmailChange({ currentEmail: "asha@gmail.com", newEmail: "a@nestnbest.in" });
    const lines = await applyEmailChange(plan);
    assert.equal(users[0].email, "a@nestnbest.in");
    assert.match(lines.join("\n"), /Notice to the old address failed/);
    assert.equal(audits[0].channel, "");
  });
});

describe("createFirstHr", () => {
  const ready = { hrRole: { _id: "rHr", isActive: true }, permissionCount: 150, missingPermissions: [], activeHr: [], emailTaken: false, employeeIdTaken: false };
  const args = { email: " Asha.Rao@NestNBest.in ", name: "Asha Rao" };

  it("parses its arguments", () => {
    assert.deepEqual(parseFirstHrArgs(["a@b.in", "--name", "Asha Rao", "--dry-run"]), { dryRun: true, email: "a@b.in", name: "Asha Rao" });
    assert.match(parseFirstHrArgs(["a@b.in", "--name"]).error, /needs a value/);
    assert.match(parseFirstHrArgs(["a@b.in", "--password", "x"]).error, /Unknown option/);
    assert.match(parseFirstHrArgs([]).error, /exactly one email/);
  });

  it("refuses when an active HR exists, the email is a placeholder or taken, or roles aren't initialised", () => {
    assert.match(planFirstHr(args, { ...ready, activeHr: ["x@y.in"] }).error, /active HR account already exists/);
    assert.match(planFirstHr({ ...args, email: "hr@demo.com" }, ready).error, /placeholder/);
    assert.match(planFirstHr(args, { ...ready, emailTaken: true }).error, /already the sign-in email/);
    assert.match(planFirstHr(args, { ...ready, permissionCount: 0 }).error, /init:permissions/);
    assert.match(planFirstHr(args, { ...ready, hrRole: null }).error, /init:permissions/);
    assert.match(planFirstHr(args, { ...ready, missingPermissions: ["role.manage"] }).error, /init:permissions/);
    assert.match(planFirstHr({ ...args, name: "" }, ready).error, /full name/);
  });

  it("an employee profile needs both the ID and the joining date", () => {
    assert.match(planFirstHr({ ...args, employeeId: "EMP100" }, ready).error, /both --employee-id and --joining-date/);
    assert.match(planFirstHr({ ...args, employeeId: "EMP100", joiningDate: "11-12-2026" }, ready).error, /YYYY-MM-DD/);
    assert.match(planFirstHr({ ...args, employeeId: "EMP100", joiningDate: "2026-12-11" }, { ...ready, employeeIdTaken: true }).error, /already used/);
    assert.equal(planFirstHr({ ...args, employeeId: "EMP100", joiningDate: "2026-12-11" }, ready).wantsProfile, true);
    assert.match(planFirstHr(args, ready).lines.join("\n"), /Employee profile: none .*can't mark their own attendance/);
  });

  it("creates the HR account (no known password), the profile when asked, and an audit entry", async () => {
    const created = [];
    const audits = [];
    Object.assign(accountDeps, {
      now: () => NOW,
      hrRole: async () => ({ _id: "rHr", isActive: true, permissions: ["p1", "p2", "p3"] }),
      permissionCount: async () => 150,
      permissionIds: async (codes) => codes.map((code, i) => ({ _id: `p${i + 1}`, code })),
      activeHrAccounts: async () => [],
      findUserByEmail: async () => null,
      employeeIdTaken: async () => null,
      createUser: async (fields) => (created.push(["user", fields]), { _id: "new1", ...fields }),
      createProfile: async (fields) => created.push(["profile", fields]),
      audit: async (entry) => audits.push(entry),
    });
    const a = { ...args, employeeId: "EMP100", joiningDate: "2026-12-11" };
    const plan = await loadFirstHr(a);
    assert.ok(!plan.error, plan.error);
    await applyFirstHr(plan, a, { database: "hrms_smoke", account: "dev" });
    assert.deepEqual(created[0], ["user", { name: "Asha Rao", email: "asha.rao@nestnbest.in", role: "hr", roles: ["rHr"], mustSetPassword: false, isActive: true }]);
    assert.equal(created[1][1].employeeId, "EMP100");
    assert.equal(created[1][1].user, "new1");
    assert.equal(audits[0].action, "first_hr_created");
    assert.equal(audits[0].via, "script");
    assert.ok(!("password" in created[0][1]) && !("passwordHash" in created[0][1]), "the random hash is made inside createUser and never seen");
  });

  it("refuses through load when the HR role lacks an essential permission", async () => {
    Object.assign(accountDeps, {
      hrRole: async () => ({ _id: "rHr", isActive: true, permissions: ["p1"] }),
      permissionCount: async () => 150,
      permissionIds: async (codes) => codes.map((code, i) => ({ _id: `p${i + 1}`, code })),
      activeHrAccounts: async () => [],
      findUserByEmail: async () => null,
    });
    assert.match((await loadFirstHr(args)).error, /role\.manage, employee\.create/);
  });

  it("removes the account again if the profile can't be created", async () => {
    const removed = [];
    Object.assign(accountDeps, {
      createUser: async (fields) => ({ _id: "new2", ...fields }),
      createProfile: async () => {
        throw new Error("duplicate");
      },
      removeUser: async (id) => removed.push(id),
      audit: async () => assert.fail("no audit on failure"),
    });
    await assert.rejects(applyFirstHr({ email: "a@nestnbest.in", name: "A B", wantsProfile: true, state: { hrRole: { _id: "r" } } }, { employeeId: "E", joiningDate: "2026-12-11" }), /removed again/);
    assert.deepEqual(removed, ["new2"]);
  });
});

describe("the scripts and the placeholder list", () => {
  it("both scripts load env and runScript, take --dry-run, confirm by typing the database name, and never touch a password", () => {
    for (const file of ["src/scripts/setUserEmail.js", "src/scripts/createFirstHr.js", "src/scripts/setUserActive.js"]) {
      const src = read(file);
      assert.match(src, /import "\.\.\/config\/loadEnv\.js";/, file);
      assert.match(src, /runScript\(/, file);
      assert.match(src, /npm run prod -- src\/scripts\//, file);
      assert.match(src, /--dry-run/, file);
      assert.match(src, /Type the database name \(\$\{database\}\)/, file);
      assert.match(src, /process\.stdin\.isTTY/, file);
      assert.doesNotMatch(src, /passwordHash|bcrypt|resetCode/, file);
    }
  });

  it("the account audit knows the new actions", () => {
    for (const a of ["email_changed", "first_hr_created", "password_changed", "account_deactivated", "account_activated"]) assert.ok(ACCOUNT_ACTIONS.includes(a));
  });

  it("listPlaceholderEmails prints the setUserEmail command for each account, dry run first, without running it", () => {
    assert.equal(setEmailCommand("hr@demo.com"), "npm run prod -- src/scripts/setUserEmail.js hr@demo.com <real-email> --dry-run");
    const src = read("src/scripts/listPlaceholderEmails.js");
    assert.match(src, /setEmailCommand\(row\.email\)/);
    assert.match(src, /employee profile: \$\{withProfile\.has\(String\(row\._id\)\) \? "yes" : "no"\}/, "shows whether each has an employee profile");
    assert.doesNotMatch(src, /\.(updateOne|updateMany|insertOne|deleteOne|deleteMany|bulkWrite|findOneAndUpdate)\(/, "still read-only");
    assert.doesNotMatch(src, /setUserEmail\.js"\)|child_process|import\(.*setUserEmail/);
  });
});

describe("setUserActive", () => {
  const acct = { _id: "u9", name: "Old HR", email: "hr@demo.com", role: "hr", isActive: true };

  it("parses its arguments", () => {
    assert.deepEqual(parseActiveArgs(["a@b.in", "--deactivate", "--dry-run"]), { email: "a@b.in", mode: "deactivate", dryRun: true });
    assert.match(parseActiveArgs(["a@b.in"]).error, /exactly one of/);
    assert.match(parseActiveArgs(["a@b.in", "--activate", "--deactivate"]).error, /exactly one of/);
    assert.match(parseActiveArgs(["a@b.in", "--activate", "--force"]).error, /Unknown option/);
  });

  it("works without a profile; with one, deactivating sets its status inactive as the Employees page does; activating leaves it", () => {
    assert.match(planActiveChange({ user: acct, mode: "deactivate" }).lines.join("\n"), /Employee profile: none/);
    const off = planActiveChange({ user: acct, profile: { employeeId: "EMP001", employmentStatus: "active" }, mode: "deactivate" });
    assert.equal(off.profileUpdate, true);
    assert.match(off.lines.join("\n"), /status active -> inactive/);
    assert.equal(planActiveChange({ user: acct, profile: { employeeId: "E", employmentStatus: "inactive" }, mode: "deactivate" }).profileUpdate, false);
    const on = planActiveChange({ user: { ...acct, isActive: false }, profile: { employeeId: "E", employmentStatus: "inactive" }, mode: "activate" });
    assert.equal(on.profileUpdate, false);
    assert.match(on.lines.join("\n"), /unchanged.*Rejoin/);
  });

  it("refuses a no-op and an unknown account", () => {
    assert.match(planActiveChange({ user: { ...acct, isActive: false }, mode: "deactivate" }).error, /already deactivated/);
    assert.match(planActiveChange({ user: acct, mode: "activate" }).error, /already active/);
    assert.match(planActiveChange({ user: null, mode: "activate" }).error, /No account/);
  });

  const fakes = (state) => {
    Object.assign(accountDeps, {
      now: () => NOW,
      findUserByEmail: async (email) => state.users.find((u) => u.email === email) || null,
      findProfile: async (id) => state.profiles.find((p) => p.user === id) || null,
      assertCanDeactivate: async (id) => {
        const holders = state.users.filter((u) => u.isActive !== false && u.roleManage).map((u) => u._id);
        if (holders.length === 1 && holders[0] === id) throw Object.assign(new Error("At least one active user must keep role.manage."), { status: 409 });
      },
      updateUser: async (filter, update) => {
        const u = state.users.find((x) => x._id === filter._id && (filter.isActive === false ? x.isActive === false : x.isActive !== false));
        if (!u) return null;
        Object.assign(u, update.$set);
        for (const k of Object.keys(update.$unset || {})) delete u[k];
        return u;
      },
      updateProfile: async (filter, update) => {
        const p = state.profiles.find((x) => x.user === filter.user && x.employmentStatus !== "inactive");
        if (p) Object.assign(p, update.$set);
        return { modifiedCount: p ? 1 : 0 };
      },
      audit: async (entry) => state.audits.push(entry),
    });
  };

  it("deactivating ends every session, sets the profile inactive and audits; reactivating turns sign-in back on only", async () => {
    const state = {
      users: [{ ...acct, roleManage: true, resetCodeHash: "r" }, { _id: "u2", email: "asha@nestnbest.in", isActive: true, roleManage: true }],
      profiles: [{ user: "u9", employeeId: "EMP001", employmentStatus: "active" }],
      audits: [],
    };
    fakes(state);
    const plan = await loadActiveChange({ email: " HR@demo.com ", mode: "deactivate" });
    assert.ok(!plan.error, plan.error);
    await applyActiveChange(plan, { database: "hrms_smoke", account: "dev" });
    assert.equal(state.users[0].isActive, false);
    assert.equal(state.users[0].passwordChangedAt, NOW, "every session ends");
    assert.equal("resetCodeHash" in state.users[0], false);
    assert.equal(state.profiles[0].employmentStatus, "inactive");
    assert.equal(state.audits[0].action, "account_deactivated");
    assert.equal(state.audits[0].via, "script");

    const back = await loadActiveChange({ email: "hr@demo.com", mode: "activate" });
    await applyActiveChange(back, { database: "hrms_smoke" });
    assert.equal(state.users[0].isActive, true);
    assert.equal(state.profiles[0].employmentStatus, "inactive", "the profile is left to HR's Rejoin");
    assert.equal(state.audits[1].action, "account_activated");
    assert.doesNotMatch(JSON.stringify(state.audits), /password(?!ChangedAt)|hash/i);
  });

  it("refuses to deactivate the last active account able to manage roles, in the dry run and at apply time", async () => {
    const state = { users: [{ ...acct, roleManage: true }, { _id: "u2", email: "asha@nestnbest.in", isActive: true, roleManage: true }], profiles: [], audits: [] };
    fakes(state);
    const plan = await loadActiveChange({ email: "hr@demo.com", mode: "deactivate" });
    assert.ok(!plan.error);
    state.users[1].isActive = false; // the other holder goes meanwhile
    await assert.rejects(applyActiveChange(plan), /role\.manage/);
    assert.equal(state.users[0].isActive, true);
    assert.equal(state.audits.length, 0);
    assert.match((await loadActiveChange({ email: "hr@demo.com", mode: "deactivate" })).error, /role\.manage.*Nothing was changed/);
  });
});