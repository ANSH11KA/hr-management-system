// API smoke test of Company Profile and the Day 4-6 flows (Day 6 payroll
// included):
//
//   npm run smoke:local  the usual run: a fresh hrms_smoke on the local
//                        MongoDB with its own API (scripts-dev/smokeLocal.mjs),
//                        dropped afterwards; nothing written to Atlas
//   npm run dev + npm run smoke:dev
//                        on hrms_dev (Atlas), on purpose only (a final run
//                        before a deploy); its data stays in hrms_dev
//
// Refuses to run unless EXPECTED_DB_NAME matches the connection string, the
// database is hrms_dev or a local hrms_smoke, and the running API uses that
// same database. Creates
// fresh employees, a company, leave and attendance each run (data stays in
// hrms_dev). Dates are relative to today, so it can be rerun any day.
// Fixtures the API can't create (a second HR user, past attendance) and the
// credit jobs run in-process through the server's own modules.
// Prints a pass/fail table; exit code 1 if anything failed.
// SMOKE_API_URL overrides http://localhost:5000/api.
import "../src/config/dns.js";

import jwt from "jsonwebtoken";
import { connectDB } from "../src/config/db.js";
import { finishScript } from "../src/config/runScript.js";
import { dbNameFromUri } from "../src/config/dbGuard.js";
import User from "../src/modules/users/models/User.js";
import Role from "../src/modules/users/models/Role.js";
import Employee from "../src/modules/employees/models/Employee.js";
import Attendance from "../src/modules/attendance/models/Attendance.js";
import Policy from "../src/modules/policies/models/Policy.js";
import Announcement from "../src/modules/announcements/models/Announcement.js";
import Location from "../src/modules/organization/models/Location.js";
import Holiday from "../src/modules/attendance/models/Holiday.js";
import LeaveRequest from "../src/modules/leave/models/LeaveRequest.js";
import CompanyBankAccount from "../src/modules/organization/models/CompanyBankAccount.js";
import Permission from "../src/modules/users/models/Permission.js";
import AccountAudit from "../src/modules/auth/models/AccountAudit.js";
import { applyActiveChange, applyEmailChange, loadActiveChange, loadEmailChange, loadFirstHr } from "../src/modules/users/services/accountAdmin.js";
import { hashCode } from "../src/modules/auth/services/passwordService.js";
import { encrypt } from "../src/modules/employees/utils/employeeEncryption.js";
import { encryptSecret, hashSecret } from "../src/shared/utils/secretField.js";
import Award from "../src/modules/celebrations/models/Award.js";
import JobLock from "../src/modules/notifications/models/JobLock.js";
import { EMPLOYEE_AREA, getFileStore } from "../src/shared/storage/fileStore.js";
import { Readable } from "node:stream";
import mongoose from "mongoose";
import { addDays as plusDays } from "../src/modules/celebrations/services/celebrationRules.js";
import { runCompOffCreditJob, runMonthlyCreditJob } from "../src/modules/leave/services/leavePolicyService.js";
import { addDays, isWeeklyOff } from "../src/shared/utils/rules.js";
import { todayStr } from "../src/shared/utils/time.js";

// Two databases only: hrms_smoke on the local MongoDB (npm run smoke:local,
// which creates it, starts its own API and drops it afterwards: the usual
// run), or hrms_dev on Atlas on purpose (npm run smoke:dev, e.g. one final
// run before a deploy).
const SMOKE_DB = "hrms_smoke";
const DEV_DB = dbNameFromUri(process.env.MONGO_URI);
const localHost = /^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(process.env.MONGO_URI || "");
if (process.env.EXPECTED_DB_NAME !== DEV_DB || !(DEV_DB === "hrms_dev" || (DEV_DB === SMOKE_DB && localHost))) {
  console.error(`Refusing to run: the smoke test only runs against hrms_smoke on the local MongoDB (npm run smoke:local) or hrms_dev (npm run smoke:dev).`);
  process.exit(1);
}
await connectDB({ script: true });

const API = process.env.SMOKE_API_URL || "http://localhost:5000/api";

// The demo accounts' password: printed once by npm run seed; kept only in
// .env.development.local (DEMO_PASSWORD), never in the repository.
// Optional: when it is unset or no longer works (you set your own password
// with resetPassword.js), the demo accounts get a signed session instead
// (demoSession below).
const DEMO_PASSWORD = process.env.DEMO_PASSWORD || "";
const RUN = Date.now().toString(36).slice(-5);
// Notifications created by this run (ISO time, compared with createdAt).
const STARTED_AT = new Date(Date.now() - 60000).toISOString();
const results = [];
const record = (area, check, pass, detail = "") => {
  results.push({ area, check, result: pass ? "PASS" : "FAIL", detail: String(detail).slice(0, 160) });
};

const call = async (method, path, token, body) => {
  const res = await fetch(API + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* empty body */
  }
  return { status: res.status, data };
};
const msg = (r) => `${r.status} ${r.data?.message || ""}${r.data?.errors ? " " + JSON.stringify(r.data.errors) : ""}`;
// Run one check; an exception is a FAIL, not a crash.
const check = async (area, name, fn) => {
  try {
    const out = await fn();
    if (out === true || out === undefined) record(area, name, true);
    else if (out === false) record(area, name, false);
    else record(area, name, out.pass, out.detail);
  } catch (error) {
    record(area, name, false, `threw: ${error.message}`);
  }
};
const expect = (r, status, extra = () => true) => ({ pass: r.status === status && extra(r.data), detail: msg(r) });

const login = async (email, manager = false, password = DEMO_PASSWORD) => {
  const r = await call("POST", manager ? "/auth/manager-login" : "/auth/login", null, { email, password });
  if (r.status !== 200) throw new Error(`login ${email}: ${msg(r)}`);
  return r.data.token;
};

// A session for a seeded demo account (hr@demo.com, emp@demo.com). Logs in
// with DEMO_PASSWORD when it still works. Otherwise signs the session token
// the API would issue at login (auth.js generateToken: { id }, JWT_SECRET
// from .env.development.local), so the run doesn't depend on the demo
// accounts' passwords. The login flow itself is still checked through the
// accounts this run creates and signs in with (Invite, Create employee).
const demoLogins = {};
const demoSession = async (email) => {
  if (DEMO_PASSWORD) {
    const r = await call("POST", "/auth/login", null, { email, password: DEMO_PASSWORD });
    if (r.status === 200) {
      demoLogins[email] = "DEMO_PASSWORD";
      return r.data.token;
    }
    if (r.status !== 401) throw new Error(`login ${email}: ${msg(r)}`);
  }
  const user = await User.findOne({ email }).select("_id isActive").lean();
  if (!user || user.isActive === false) throw new Error(`${email} isn't an active user on ${DEV_DB}. Run npm run seed.`);
  if (!process.env.JWT_SECRET) throw new Error("JWT_SECRET is not set in .env.development.local.");
  demoLogins[email] = "signed session (DEMO_PASSWORD doesn't match)";
  return jwt.sign({ id: String(user._id) }, process.env.JWT_SECRET, { expiresIn: "1h" });
};
const balanceOf = (data, code) => {
  const row = (data?.balances || []).find((item) => item.code === code);
  return row ? Number(row.balance ?? row.available ?? row.current) : NaN;
};
const leaveId = (r) => r.data?.leave?._id || r.data?._id || r.data?.leaveRequest?._id;

// ---------- Dates (relative to today, IST) ----------
const TODAY = todayStr();
const MONTH = TODAY.slice(0, 7);
const POLICY_START = "2026-04-01";
const monthIndex = (date) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
// EL from the policy start (or a 2025 joiner's first month) to this month.
const EXPECTED_EL = monthIndex(TODAY) - monthIndex(POLICY_START) + 1;
const nextOrSame = (date, weekday) => {
  let d = date;
  while (new Date(`${d}T00:00:00Z`).getUTCDay() !== weekday) d = addDays(d, 1);
  return d;
};
const MON = nextOrSame(addDays(TODAY, 7), 1); // a Monday at least a week ahead
const D = (n) => addDays(MON, n); // MON+0 .. working days Mon-Sat; MON+6 is a Sunday
const lastSunday = (() => {
  let d = addDays(TODAY, -1);
  while (new Date(`${d}T00:00:00Z`).getUTCDay() !== 0) d = addDays(d, -1);
  return d;
})();
const pastWorkdays = [];
for (let d = addDays(TODAY, -1); pastWorkdays.length < 2; d = addDays(d, -1)) if (!isWeeklyOff(d)) pastWorkdays.push(d);
const [HALF_DAY, MISSED_DAY] = pastWorkdays;
const HOLIDAY = D(15); // a Tuesday

try {
  await fetch(API.replace(/\/api$/, "/"));
} catch {
  console.error(`Refusing to run: no API at ${API}. Start it first with npm run dev.`);
  process.exitCode = 1;
  await finishScript();
  process.exit(1);
}
const hr = await demoSession("hr@demo.com");
const emp = await demoSession("emp@demo.com");
for (const [email, how] of Object.entries(demoLogins)) console.log(`${email}: ${how}`);

// The API must be using the same database (and, for a signed session, the
// same JWT_SECRET) as the fixtures.
{
  const me = await call("GET", "/auth/me", hr);
  if (me.status === 401) {
    console.error(`Refusing to run: the API at ${API} rejects the hr@demo.com session (${msg(me)}). Is it running with .env.development.local (npm run dev)?`);
    process.exitCode = 1;
    await finishScript();
    process.exit(1);
  }
  const apiUserId = String(me.data?.user?._id || me.data?.user?.id || me.data?._id || me.data?.id || "");
  const local = await User.findOne({ email: "hr@demo.com" }).select("_id").lean();
  if (!local || apiUserId !== String(local._id)) {
    console.error(`Refusing to run: the API at ${API} is not using ${DEV_DB} (start it with npm run dev).`);
    process.exitCode = 1;
    await finishScript();
    process.exit(1);
  }
}

// ---------- Start from a known state ----------
// Every shared setting the run changes is reset here, not only in the
// cleanup where it is changed: a run stopped part-way (e.g. inside the
// approval-chain section) leaves it behind, and the next run's leave checks
// then fail for no reason in the code. Settings of the companies the run
// creates (DAR deadline, help-request review, payroll) are set explicitly
// where each company is created.
await check("Reset", "leave approval chain cleared (one-step review)", async () => {
  const r = await call("PUT", "/leave-policy/approval-chain", hr, { chain: [] });
  return expect(r, 200, (d) => Array.isArray(d.chain) && d.chain.length === 0);
});
await check("Reset", "HR (EMP001) has no manager", async () => {
  await Employee.updateOne({ employeeId: "EMP001" }, { $set: { manager: null } });
  const hrSelf = await Employee.findOne({ employeeId: "EMP001" }).select("manager").lean();
  return { pass: Boolean(hrSelf) && !hrSelf.manager, detail: hrSelf ? `manager=${hrSelf.manager}` : "EMP001 not found" };
});

// ---------- Jobs page: leave credits say why nothing is credited ----------
await check("Jobs", "leave credits show the 'no policy start date' notice exactly when none is set", async () => {
  const [settings, page] = [await call("GET", "/leave-policy/settings", hr), await call("GET", "/notifications/jobs", hr)];
  const notice = (page.data?.jobs || []).find((j) => j.key === "leave-credits")?.notice;
  const unset = !settings.data?.policyStartDate;
  return { pass: settings.status === 200 && page.status === 200 && Boolean(notice) === unset && (!notice || (notice.link === "/leave-policy" && /no leave policy start date/.test(notice.text))), detail: `start=${settings.data?.policyStartDate || "none"} notice=${Boolean(notice)}` };
});

// ---------- Leave policy: backfill from 2026-04-01 ----------
await check("Leave policy", "backfill preview (2026-04-01)", async () => {
  const r = await call("POST", "/leave-policy/backfill/preview", hr, { policyStartDate: POLICY_START });
  return expect(r, 200);
});
await check("Leave policy", "backfill apply (2026-04-01)", async () => {
  const r = await call("POST", "/leave-policy/backfill/apply", hr, { policyStartDate: POLICY_START });
  return expect(r, 200);
});
await check("Leave policy", "settings show the start date", async () => {
  const r = await call("GET", "/leave-policy/settings", hr);
  return expect(r, 200, (d) => d.policyStartDate === POLICY_START);
});
await check("Balances", `seeded employee has ${EXPECTED_EL} EL (one per month since the policy start)`, async () => {
  const r = await call("GET", "/leave-balances/me", emp);
  return { pass: r.status === 200 && balanceOf(r.data, "EL") === EXPECTED_EL, detail: `${r.status} EL=${balanceOf(r.data, "EL")}` };
});
await check("Leave policy", "backfill apply again is a no-op", async () => {
  await call("POST", "/leave-policy/backfill/apply", hr, { policyStartDate: POLICY_START });
  const r = await call("GET", "/leave-balances/me", emp);
  return { pass: balanceOf(r.data, "EL") === EXPECTED_EL, detail: `EL=${balanceOf(r.data, "EL")}` };
});
await check("Leave policy", "employee can't open policy admin", async () => expect(await call("GET", "/leave-policy/settings", emp), 403));

// ---------- Company Profile ----------
let companyId;
await check("Company", "create", async () => {
  const r = await call("POST", "/organization/companies", hr, { name: `Smoke ${RUN} Pvt Ltd`, entityType: "private_limited", workingDays: [1, 2, 3, 4, 5, 6] });
  companyId = r.data?.company?._id;
  return expect(r, 201);
});
await check("Company", "list includes it", async () => {
  const r = await call("GET", "/organization/companies", hr);
  return expect(r, 200, (d) => d.companies.some((c) => c._id === companyId));
});
await check("Company", "get with profile status", async () => expect(await call("GET", `/organization/companies/${companyId}`, hr), 200, (d) => d.company?.profile?.sections));
await check("Company", "save contact section", async () =>
  expect(
    await call("PUT", `/organization/companies/${companyId}/contact`, hr, {
      contactEmail: "info@smoke.example",
      hrEmail: "hr@smoke.example",
      phone: "9876543210",
      website: "https://smoke.example",
      primaryContact: { name: "Asha Rao", designation: "Director" },
    }),
    200
  ));
await check("Company", "contact validation (bad email) -> 400", async () =>
  expect(await call("PUT", `/organization/companies/${companyId}/contact`, hr, { contactEmail: "not-an-email" }), 400));
// The run's employees belong to this company, so its DAR deadline (11:00)
// and help-request review setting (review only across teams) are what the
// DAR and help-request checks expect; set explicitly, not left to defaults.
await check("Company", "save settings section (DAR deadline 11:00, help review across teams only)", async () =>
  expect(
    await call("PUT", `/organization/companies/${companyId}/settings`, hr, {
      country: "India",
      currency: "INR",
      timezone: "Asia/Kolkata",
      financialYearStartMonth: 4,
      dateFormat: "DD/MM/YYYY",
      language: "en",
      workingDays: [1, 2, 3, 4, 5, 6],
      darDeadlineTime: "11:00",
      helpRequestAlwaysReview: false,
    }),
    200
  ));
await check("Reset", "company DAR deadline and help-request review as expected", async () => {
  const r = await call("GET", `/organization/companies/${companyId}`, hr);
  const c = r.data?.company || {};
  return { pass: r.status === 200 && c.darDeadlineTime === "11:00" && c.helpRequestAlwaysReview === false, detail: `${r.status} deadline=${c.darDeadlineTime} alwaysReview=${c.helpRequestAlwaysReview}` };
});
await check("Company", "save signatories", async () =>
  expect(
    await call("PUT", `/organization/companies/${companyId}/signatories`, hr, {
      signatories: [
        {
          name: "Asha Rao",
          designation: "director",
          din: "01234567",
          officialEmail: "asha@smoke.example",
          mobile: "9876543210",
          aadhaar: "0123",
          dscs: [{ type: "class3_combo", certificateNo: "SMK1", issuedOn: "2025-01-01", validTill: "2027-01-01", slotNo: "A1", portals: ["mca", "gst"] }],
        },
      ],
    }),
    200,
    (d) => d.signatories?.[0]?.dscs?.length === 1 && d.signatories[0].aadhaarMasked.endsWith("0123")
  ));
await check("Company", "a signatory without a DSC is refused", async () =>
  expect(
    await call("PUT", `/organization/companies/${companyId}/signatories`, hr, {
      signatories: [{ name: "Ravi Iyer", designation: "director", dscs: [] }],
    }),
    400,
    (d) => Boolean(d.fields?.["signatories.0.dscs"])
  ));
for (const section of ["legal", "tax", "portals", "signatories", "documents", "bank-accounts"]) {
  await check("Company", `get ${section}`, async () => expect(await call("GET", `/organization/companies/${companyId}/${section}`, hr), 200));
}
await check("Company", "audit log has the contact change", async () => {
  const r = await call("GET", `/organization/companies/${companyId}/audit`, hr);
  const text = JSON.stringify(r.data);
  return { pass: r.status === 200 && text.includes("hrEmail"), detail: `${r.status} ${text.length} chars` };
});
await check("Company", "employee can't read companies", async () => expect(await call("GET", "/organization/companies", emp), 403));

// ---------- People for the Day 4 flows ----------
// HR never sets a password: the employee sets it from the invite link.
const NEW_PASSWORD = "Monsoon2026!";
const createEmployee = async (key, role, managerId = null) => {
  const r = await call("POST", "/employees", hr, {
    email: `${key}.${RUN}@demo.com`,
    role,
    employeeId: `${key.toUpperCase()}${RUN}`,
    department: "Engineering",
    joiningDate: "2025-01-15",
    personal: { firstName: "Smoke", lastName: key },
    company: companyId,
    ...(managerId ? { manager: managerId } : {}),
  });
  if (r.status !== 201) throw new Error(`create ${key}: ${msg(r)}`);
  const set = await call("POST", `/auth/invite/${r.data.invite?.token}`, null, { password: NEW_PASSWORD });
  if (set.status !== 200) throw new Error(`invite ${key}: ${msg(set)}`);
  return { id: r.data.employee._id, invite: r.data.invite, token: await login(`${key}.${RUN}@demo.com`, role === "manager", NEW_PASSWORD) };
};
const mgr = await createEmployee("mgr", "manager");
const emp2 = await createEmployee("emp", "employee", mgr.id);
const outsider = await createEmployee("out", "employee");
// Fixture: a second HR user (there is no API to grant the hr role).
const hr2Seed = await createEmployee("hrtwo", "employee");
const hrRole = await Role.findOne({ code: "hr" }).lean();
await User.updateOne({ _id: (await Employee.findById(hr2Seed.id).lean()).user }, { $set: { role: "hr", roles: [hrRole._id] } });
const hr2 = { id: hr2Seed.id, token: await login(`hrtwo.${RUN}@demo.com`, false, NEW_PASSWORD) };
const hrEmployee = await Employee.findOne({ employeeId: "EMP001" }).lean();
const seededEmp = await Employee.findOne({ employeeId: "EMP002" }).lean();
record("Setup", "manager, report, outsider and second HR user created (via invite links)", true, `run ${RUN}`);

// ---------- DSC custody: issue -> accept -> return -> accept return ----------
{
  const section = await call("GET", `/organization/companies/${companyId}/signatories`, hr);
  const signatory = section.data?.signatories?.[0];
  const dscId = signatory?.dscs?.[0]?._id;
  const dscUrl = (action) => `/organization/companies/${companyId}/dscs/${dscId}/${action}`;
  const statusIs = (status) => (d) => d.dsc?.custody?.status === status;

  await check("DSC", "secrets: reveal refused without dsc.secret.read (nobody by default)", async () =>
    expect(await call("POST", dscUrl("reveal"), hr, { field: "tokenPassword", password: "x" }), 403));
  await check("DSC", "HR issues the DSC to an employee", async () =>
    expect(await call("POST", dscUrl("issue"), hr, { employeeId: emp2.id }), 200, statusIs("issue_pending")));
  await check("DSC", "someone else can't accept it", async () => expect(await call("POST", `/dscs/${dscId}/accept`, outsider.token), 403));
  await check("DSC", "My DSCs lists it for the employee", async () =>
    expect(await call("GET", "/dscs/me", emp2.token), 200, (d) => d.dscs?.some((dsc) => dsc._id === dscId && dsc.hasTokenPassword === undefined)));
  await check("DSC", "the employee accepts it", async () => expect(await call("POST", `/dscs/${dscId}/accept`, emp2.token), 200, statusIs("with_employee")));
  await check("DSC", "a DSC out of the box can't be removed", async () =>
    expect(await call("PUT", `/organization/companies/${companyId}/signatories`, hr, { signatories: [] }), 400));
  await check("DSC", "the employee returns it", async () => expect(await call("POST", `/dscs/${dscId}/return`, emp2.token), 200, statusIs("return_pending")));
  await check("DSC", "HR accepts the return; the custody log has 4 entries", async () =>
    expect(await call("POST", dscUrl("accept-return"), hr), 200, (d) => d.dsc?.custody?.status === "in_box" && d.dsc.custodyLog?.length === 4));
}

// ---------- Create employee: invite, validation, drafts ----------
const basic = (key, extra = {}) => ({
  email: `${key}.${RUN}@demo.com`,
  role: "employee",
  employeeId: `${key.toUpperCase()}${RUN}`,
  department: "Engineering",
  joiningDate: "2025-01-15",
  personal: { firstName: "Smoke", lastName: key },
  company: companyId,
  ...extra,
});
await check("Create employee", "a password from HR is refused", async () =>
  expect(await call("POST", "/employees", hr, basic("pw", { password: "Chosen-by-HR-1" })), 400));
await check("Create employee", "a full Aadhaar number is refused (last 4 only)", async () =>
  expect(await call("POST", "/employees", hr, basic("aad", { personal: { firstName: "Smoke", lastName: "aad", aadhaarNumber: "234567890123" } })), 400));
await check("Create employee", "a company PAN is refused (4th letter P)", async () =>
  expect(await call("POST", "/employees", hr, basic("pan", { personal: { firstName: "Smoke", lastName: "pan", panNumber: "AAACR1234K" } })), 400));
await check("Create employee", "biometric attendance without consent is refused", async () => {
  const r = await call("POST", "/employees", hr, basic("bio", { attendance: { mode: "biometric" } }));
  return expect(r, 400, (d) => d.errors?.["attendance.biometricConsent.given"]);
});
let invited;
await check("Create employee", "created with identity, statutory and consent; no login until the invite is used", async () => {
  const r = await call(
    "POST",
    "/employees",
    hr,
    basic("inv", {
      personal: { firstName: "Smoke", lastName: "inv", aadhaarLast4: "0123", panNumber: "ABCPR1234K", fatherName: "Mohan Rao" },
      bank: { accountNumber: "50100123456789", ifscCode: "HDFC0001234", micr: "560240005" },
      statutory: { pfApplicable: true, uan: "100123456789" },
      attendance: { mode: "web_and_biometric", deviceUserId: "E-1", biometricConsent: { given: true, date: TODAY, method: "signed_form" } },
    })
  );
  invited = r.data;
  const saved = await Employee.findById(r.data?.employee?._id).select("+personal.aadhaarNumber").lean();
  const user = await User.findById(saved?.user).select("+inviteTokenHash +passwordHash").lean();
  const noLogin = await call("POST", "/auth/login", null, { email: `inv.${RUN}@demo.com`, password: "Guessed-Password-1" });
  return {
    pass:
      r.status === 201 &&
      r.data.invite?.token?.length === 43 &&
      saved.personal.aadhaarLast4 === "0123" &&
      !saved.personal.aadhaarNumber &&
      saved.attendance.biometricConsent.given === true &&
      user.mustSetPassword === true &&
      user.inviteTokenHash !== r.data.invite.token &&
      noLogin.status === 401,
    detail: `${msg(r)} last4=${saved?.personal?.aadhaarLast4} mustSet=${user?.mustSetPassword} login=${noLogin.status}`,
  };
});
await check("Invite", "link shows who it's for", async () =>
  expect(await call("GET", `/auth/invite/${invited.invite.token}`, null), 200, (d) => d.email === `inv.${RUN}@demo.com`));
await check("Invite", "weak password refused", async () => expect(await call("POST", `/auth/invite/${invited.invite.token}`, null, { password: "short" }), 400));
await check("Invite", "regenerating replaces the old link", async () => {
  const r = await call("POST", `/employees/${invited.employee._id}/invite`, hr, {});
  const old = await call("GET", `/auth/invite/${invited.invite.token}`, null);
  const ok = r.status === 200 && old.status === 404;
  invited.invite = r.data?.invite || invited.invite;
  return { pass: ok, detail: `new ${r.status}, old link ${old.status}` };
});
await check("Invite", "employee can't regenerate invites", async () => expect(await call("POST", `/employees/${invited.employee._id}/invite`, emp, {}), 403));
await check("Invite", "set password, then sign in", async () => {
  const set = await call("POST", `/auth/invite/${invited.invite.token}`, null, { password: NEW_PASSWORD });
  const signIn = await call("POST", "/auth/login", null, { email: `inv.${RUN}@demo.com`, password: NEW_PASSWORD });
  return { pass: set.status === 200 && signIn.status === 200, detail: `set ${msg(set)}; login ${signIn.status}` };
});
await check("Invite", "a used link can't be reused; no new invite once set", async () => {
  const reuse = await call("POST", `/auth/invite/${invited.invite.token}`, null, { password: "Another2026" });
  const regen = await call("POST", `/employees/${invited.employee._id}/invite`, hr, {});
  return { pass: reuse.status === 404 && regen.status === 409, detail: `reuse ${reuse.status}, regenerate ${regen.status}` };
});
await check("Invite", "malformed token -> 404", async () => expect(await call("GET", "/auth/invite/not-a-token", null), 404));

// ---------- Password: forgot (6-digit code) and change (docs/PASSWORD_RESET.md) ----------
// The dev email transport only logs, and never the code, so the run plants
// a known code's hash on its own throwaway account (pwa.<run>).
const pwa = await createEmployee("pwa", "employee");
const pwb = await createEmployee("pwb", "employee");
const pwaEmail = `pwa.${RUN}@demo.com`;
const pwbEmail = `pwb.${RUN}@demo.com`;
const pwaUser = await User.findOne({ email: pwaEmail }).select("_id").lean();
const pwbUser = await User.findOne({ email: pwbEmail }).select("_id").lean();
const plantCode = (code) =>
  User.updateOne({ _id: pwaUser._id }, { $set: { resetCodeHash: hashCode(pwaUser._id, code), resetExpiresAt: new Date(Date.now() + 10 * 60000), resetAttempts: 0 } });
const resetCall = (body) => call("POST", "/auth/password-reset/confirm", null, body);
await check("Password", "forgot: the same answer for an unknown email and a real one; only a hash is stored; no code in the answer", async () => {
  const real = await call("POST", "/auth/password-reset/request", null, { email: pwaEmail.toUpperCase() });
  const unknown = await call("POST", "/auth/password-reset/request", null, { email: `nobody.${RUN}@demo.com` });
  const stored = await User.findById(pwaUser._id).select("+resetCodeHash +resetExpiresAt +resetAttempts").lean();
  return {
    pass:
      real.status === 200 && unknown.status === 200 && real.data?.message === unknown.data?.message &&
      !/\b\d{6}\b/.test(JSON.stringify(real.data)) && /^[0-9a-f]{64}$/.test(stored?.resetCodeHash || "") && stored?.resetAttempts === 0,
    detail: `${real.status}/${unknown.status} same=${real.data?.message === unknown.data?.message}`,
  };
});
await check("Password", "forgot: wrong codes get the unknown-email answer; after 5 the code is dead, even the right one", async () => {
  await plantCode("246810");
  const unknown = await resetCall({ email: `nobody.${RUN}@demo.com`, resetCode: "246810", password: "Harbour2027!" });
  const wrong = [];
  for (let i = 0; i < 5; i += 1) wrong.push(await resetCall({ email: pwaEmail, resetCode: "135791", password: "Harbour2027!" }));
  const right = await resetCall({ email: pwaEmail, resetCode: "246810", password: "Harbour2027!" });
  const message = unknown.data?.message;
  return {
    pass: unknown.status === 400 && wrong.every((r) => r.status === 400 && r.data?.message === message) && right.status === 400 && right.data?.message === message,
    detail: `${unknown.status} wrong=${wrong.map((r) => r.status).join(",")} right-after-5=${right.status}`,
  };
});
await check("Password", "forgot: the right code sets the password once; older sessions end; the new password signs in; audited without the code", async () => {
  await new Promise((resolve) => setTimeout(resolve, 1100)); // the old session's iat is a whole second earlier
  await plantCode("246810");
  const weak = await resetCall({ email: pwaEmail, resetCode: "246810", password: "short" });
  const ok = await resetCall({ email: pwaEmail, resetCode: "246810", password: "Harbour2027!" });
  const again = await resetCall({ email: pwaEmail, resetCode: "246810", password: "Another2027!" });
  const oldSession = await call("GET", "/auth/me", pwa.token);
  const signIn = await call("POST", "/auth/login", null, { email: pwaEmail, password: "Harbour2027!" });
  const audits = await AccountAudit.find({ user: pwaUser._id }).lean();
  return {
    pass:
      weak.status === 400 && Boolean(weak.data?.fields?.password) && ok.status === 200 && again.status === 400 && oldSession.status === 401 && signIn.status === 200 &&
      audits.some((a) => a.action === "reset_by_code") && audits.some((a) => a.action === "reset_code_sent") && !JSON.stringify(audits).includes("246810"),
    detail: `weak=${weak.status} ok=${ok.status} reuse=${again.status} old=${oldSession.status} login=${signIn.status} audits=${audits.map((a) => a.action).join(",")}`,
  };
});
await check("Password", "change mine: wrong current 400 (not 401); then other sessions end, this one gets a new token", async () => {
  const otherDevice = await login(pwbEmail, false, NEW_PASSWORD);
  await new Promise((resolve) => setTimeout(resolve, 1100));
  const wrong = await call("POST", "/auth/change-password", pwb.token, { currentPassword: "not-it-1", newPassword: "Lantern2027!", confirmPassword: "Lantern2027!" });
  const ok = await call("POST", "/auth/change-password", pwb.token, { currentPassword: NEW_PASSWORD, newPassword: "Lantern2027!", confirmPassword: "Lantern2027!" });
  const old = await call("GET", "/auth/me", otherDevice);
  const fresh = await call("GET", "/auth/me", ok.data?.token);
  return {
    pass: wrong.status === 400 && Boolean(wrong.data?.fields?.currentPassword) && ok.status === 200 && Boolean(ok.data?.token) && old.status === 401 && fresh.status === 200,
    detail: `wrong=${wrong.status} ok=${ok.status} other=${old.status} this=${fresh.status}`,
  };
});
await check("Password", "HR can't change another account's password through it: the body's user is ignored", async () => {
  const r = await call("POST", "/auth/change-password", hr, { userId: String(pwbUser._id), email: pwbEmail, currentPassword: "Lantern2027!", newPassword: "Takeover2027!" });
  const still = await call("POST", "/auth/login", null, { email: pwbEmail, password: "Lantern2027!" });
  return { pass: r.status === 400 && still.status === 200, detail: `hr=${r.status} pwb still signs in=${still.status}` };
});
await check("Password", "forgot: a 6th code request for one email in the window is refused (429)", async () => {
  const statuses = [];
  for (let i = 0; i < 6; i += 1) statuses.push((await call("POST", "/auth/password-reset/request", null, { email: `limit.${RUN}@demo.com` })).status);
  return { pass: statuses.slice(0, 5).every((s) => s === 200) && statuses[5] === 429, detail: statuses.join(",") };
});

// ---------- Account scripts: setUserEmail / createFirstHr (accountAdmin.js) ----------
// Through the same service code the scripts use (their typed confirmation
// needs a terminal). The new address is fictional; mail here is log only.
// pwb's email is put back at the end so the run's clean-up still finds it.
await check("Account scripts", "set email: dry plan, then the change: old session ends, the new email signs in (any case), the old one doesn't, audited", async () => {
  const newEmail = `pwb.${RUN}@smoke-mail.in`;
  const session = await login(pwbEmail, false, "Lantern2027!");
  await new Promise((resolve) => setTimeout(resolve, 1100));
  try {
    const plan = await loadEmailChange({ currentEmail: ` ${pwbEmail.toUpperCase()} `, newEmail: newEmail.toUpperCase() });
    const lines = (plan.lines || []).join("\n");
    const placeholder = await loadEmailChange({ currentEmail: pwbEmail, newEmail: `pwb2.${RUN}@demo.com` });
    await applyEmailChange(plan, { database: User.db.name });
    const old = await call("GET", "/auth/me", session);
    const viaNew = await call("POST", "/auth/login", null, { email: newEmail.toUpperCase(), password: "Lantern2027!" });
    const viaOld = await call("POST", "/auth/login", null, { email: pwbEmail, password: "Lantern2027!" });
    const audit = await AccountAudit.findOne({ user: pwbUser._id, action: "email_changed" }).lean();
    return {
      pass:
        !plan.error && /every current session of this account ends/.test(lines) && /Notice email: +not sent/.test(lines) && /placeholder/.test(placeholder.error || "") &&
        old.status === 401 && viaNew.status === 200 && viaOld.status === 401 && audit?.oldEmail === pwbEmail && audit?.newEmail === newEmail && audit?.via === "script",
      detail: `old session=${old.status} new email=${viaNew.status} old email=${viaOld.status} audit=${Boolean(audit)}`,
    };
  } finally {
    await User.updateOne({ _id: pwbUser._id }, { $set: { email: pwbEmail } });
  }
});
await check("Account scripts", "set active: deactivate ends sessions and blocks sign-in, profile inactive; activate lets sign-in back; both audited", async () => {
  const session = await login(pwbEmail, false, "Lantern2027!");
  await new Promise((resolve) => setTimeout(resolve, 1100));
  const pwbEmployee = await Employee.findOne({ user: pwbUser._id }).select("employmentStatus").lean();
  try {
    const off = await loadActiveChange({ email: pwbEmail.toUpperCase(), mode: "deactivate" });
    await applyActiveChange(off, { database: User.db.name });
    const old = await call("GET", "/auth/me", session);
    const blocked = await call("POST", "/auth/login", null, { email: pwbEmail, password: "Lantern2027!" });
    const profile = await Employee.findOne({ user: pwbUser._id }).select("employmentStatus").lean();
    const on = await loadActiveChange({ email: pwbEmail, mode: "activate" });
    await applyActiveChange(on, { database: User.db.name });
    const back = await call("POST", "/auth/login", null, { email: pwbEmail, password: "Lantern2027!" });
    const audits = (await AccountAudit.find({ user: pwbUser._id, action: { $in: ["account_deactivated", "account_activated"] } }).lean()).map((a) => a.action);
    return {
      pass: !off.error && old.status === 401 && blocked.status !== 200 && profile?.employmentStatus === "inactive" && back.status === 200 && audits.includes("account_deactivated") && audits.includes("account_activated"),
      detail: `old session=${old.status} sign-in while off=${blocked.status} profile=${profile?.employmentStatus} sign-in after=${back.status} audits=${audits.join(",")}`,
    };
  } finally {
    await User.updateOne({ _id: pwbUser._id }, { $set: { isActive: true } });
    await Employee.updateOne({ user: pwbUser._id }, { $set: { employmentStatus: pwbEmployee?.employmentStatus || "active" } });
  }
});await check("Account scripts", "first HR: refused while an active HR exists, and for a placeholder email", async () => {
  const exists = await loadFirstHr({ email: `first.${RUN}@smoke-mail.in`, name: "First Hr" });
  const placeholder = await loadFirstHr({ email: `first.${RUN}@demo.com`, name: "First Hr" });
  const made = await User.exists({ email: `first.${RUN}@smoke-mail.in` });
  return {
    pass: /active HR account already exists/.test(exists.error || "") && /placeholder/.test(placeholder.error || "") && !made,
    detail: `${exists.error} | ${placeholder.error}`,
  };
});

let draft;
await check("Drafts", "HR creates a draft", async () => {
  const r = await call("POST", "/employee-drafts", hr, { data: { employeeId: `DR${RUN}`, personal: { firstName: "Draft", lastName: "Person", aadhaarNumber: "234567890123" }, bank: { accountNumber: "123456789012" } }, sectionStatus: { personal: "done" } });
  draft = r.data;
  return expect(r, 201, (d) => d.revision === 1 && d.displayName === "Draft Person");
});
await check("Drafts", "read back: full Aadhaar dropped, account number kept", async () => {
  const r = await call("GET", `/employee-drafts/${draft._id}`, hr);
  return expect(r, 200, (d) => d.data.personal.aadhaarNumber === undefined && d.data.bank.accountNumber === "123456789012");
});
await check("Drafts", "stored encrypted", async () => {
  const { default: EmployeeDraft } = await import("../src/modules/employees/models/EmployeeDraft.js");
  const raw = await EmployeeDraft.findById(draft._id).select("+data").lean();
  return { pass: Boolean(raw?.data) && !raw.data.includes("Draft") && !raw.data.includes("123456789012"), detail: `${raw?.data?.slice(0, 12)}…` };
});
await check("Drafts", "autosave bumps the revision; a stale save -> 409", async () => {
  const first = await call("PUT", `/employee-drafts/${draft._id}`, hr, { revision: 1, data: { personal: { firstName: "Draft", lastName: "Person2" } } });
  const stale = await call("PUT", `/employee-drafts/${draft._id}`, hr, { revision: 1, data: { personal: { firstName: "Old" } } });
  return { pass: first.status === 200 && first.data.revision === 2 && stale.status === 409, detail: `${msg(first)} rev=${first.data?.revision}; stale ${stale.status}` };
});
await check("Drafts", "listed; employee can't see drafts", async () => {
  const list = await call("GET", "/employee-drafts", hr);
  const denied = await call("GET", "/employee-drafts", emp);
  return { pass: list.status === 200 && list.data.drafts.some((d) => d._id === draft._id) && denied.status === 403, detail: `${list.status} / ${denied.status}` };
});
await check("Drafts", "creating the employee deletes the draft", async () => {
  const r = await call("POST", "/employees", hr, basic("drf", { draftId: draft._id }));
  const gone = await call("GET", `/employee-drafts/${draft._id}`, hr);
  return { pass: r.status === 201 && gone.status === 404, detail: `create ${r.status}, draft ${gone.status}` };
});

// ---------- Education, emergency contacts, experience (HR and the employee only) ----------
{
  const BG_DOB = "1995-06-15";
  const bg = (extra = {}) => ({
    education: [{ level: "Graduate", course: "B.Com", specialization: "Accounts", institution: "Example College", boardOrUniversity: "Example University", passingYear: "2016", marksType: "percentage", marks: "72.5", rollNumber: "EC/2013/77" }],
    emergencyContacts: [
      { name: "Lata Rao", relation: "Mother", phone: "9123456780", email: "", address: "12 Lake Road, Pune" },
      { name: "Vinod Rao", relation: "Father", phone: "9123456781", email: "vinod@example.com", address: "12 Lake Road, Pune" },
    ],
    isFresher: false,
    employmentHistory: [{ company: "Acme Pvt Ltd", designation: "Accountant", fromDate: "2017-01-02", toDate: "2022-03-31", reasonForLeaving: "Moved city" }],
    references: [{ name: "Ravi Menon", company: "Acme Pvt Ltd", designation: "Finance Manager", phone: "9988776655", email: "ravi@example.com" }],
    ...extra,
  });
  const withBg = (key, background) => basic(key, { phone: "9876501234", personal: { firstName: "Smoke", lastName: key, dateOfBirth: BG_DOB }, background });
  let bgEmp;

  await check("Background", "create with education, two contacts, an employer and a reference; stored encrypted", async () => {
    const r = await call("POST", "/employees", hr, withBg("bga", bg()));
    bgEmp = r.data?.employee?._id;
    const saved = await Employee.findById(bgEmp).select("+backgroundData education emergencyContact").lean();
    return {
      pass: r.status === 201 && saved?.education?.[0]?.level === "Graduate" && saved.education[0].qualification === "B.Com" && saved.education[0].rollNumber === "EC/2013/77" && /^[a-f0-9]+:[a-f0-9]+:[a-f0-9]+$/.test(saved.backgroundData || "") && !/Lata|9123456780|Ravi/.test(saved.backgroundData) && !saved.emergencyContact?.name,
      detail: `${msg(r)} level=${saved?.education?.[0]?.level}`,
    };
  });
  await check("Background", "create refuses same contact phones, a future year of passing and 'to' before 'from', keyed by field", async () => {
    const bad = bg({
      education: [{ ...bg().education[0], passingYear: String(Number(TODAY.slice(0, 4)) + 1) }],
      emergencyContacts: [bg().emergencyContacts[0], { ...bg().emergencyContacts[1], phone: "+91 91234 56780" }],
      employmentHistory: [{ ...bg().employmentHistory[0], fromDate: "2022-04-01" }],
    });
    const r = await call("POST", "/employees", hr, withBg("bgb", bad));
    const e = r.data?.errors || {};
    return { pass: r.status === 400 && /same phone/.test(e["background.emergencyContacts.1.phone"] || "") && /future/.test(e["background.education.0.passingYear"] || "") && /before the from date/.test(e["background.employmentHistory.0.toDate"] || ""), detail: msg(r) };
  });
  await check("Background", "not a fresher: an employer and the first reference are required; a fresher needs neither", async () => {
    const missing = await call("POST", "/employees", hr, withBg("bgc", bg({ employmentHistory: [], references: [] })));
    const fresher = await call("POST", "/employees", hr, withBg("bgd", bg({ isFresher: true, employmentHistory: [], references: [] })));
    return { pass: missing.status === 400 && Boolean(missing.data?.errors?.["background.employmentHistory"]) && Boolean(missing.data?.errors?.["background.references.0.name"]) && fresher.status === 201, detail: `${msg(missing)} / ${fresher.status}` };
  });
  await check("Background", "a certificate uploaded on create is linked to its qualification", async () => {
    const form = new FormData();
    for (const [key, value] of Object.entries(withBg("bge", bg()))) form.append(key, typeof value === "object" ? JSON.stringify(value) : String(value));
    form.append("documents", new Blob(["%PDF-1.4\n%smoke resume\n"], { type: "application/pdf" }), "resume.pdf");
    form.append("documents", new Blob(["%PDF-1.4\n%smoke certificate\n"], { type: "application/pdf" }), "degree.pdf");
    form.append("documentTypes", JSON.stringify(["Resume", "Qualification Certificate"]));
    form.append("documentLinks", JSON.stringify(["", "education.0.certificate"]));
    const res = await fetch(API + "/employees", { method: "POST", headers: { Authorization: `Bearer ${hr}` }, body: form });
    const data = await res.json().catch(() => ({}));
    const saved = await Employee.findById(data?.employee?._id).lean();
    const cert = saved?.documents?.find((d) => String(d._id) === String(saved?.education?.[0]?.certificate));
    return { pass: res.status === 201 && cert?.documentType === "Qualification Certificate" && cert.originalName === "degree.pdf", detail: `${res.status} ${data?.message || ""} cert=${cert?.originalName}` };
  });
  await check("Background", "HR reads them", async () =>
    expect(await call("GET", `/employees/${bgEmp}/background`, hr), 200, (d) => d.background?.emergencyContacts?.length === 2 && d.background.references[0].name === "Ravi Menon" && d.canEdit === true));
  await check("Background", "a manager can't: 403 on the background, and the report's record and the team list leave them out", async () => {
    await call("PUT", `/employees/${emp2.id}/background`, hr, { background: bg() });
    const direct = await call("GET", `/employees/${emp2.id}/background`, mgr.token);
    const record = await call("GET", `/employees/${emp2.id}`, mgr.token);
    const list = await call("GET", "/employees?limit=100", mgr.token);
    const row = (list.data?.items || []).find((e) => String(e._id) === String(emp2.id));
    const leaked = (o) => o && ["education", "emergencyContact", "previousEmployment", "backgroundData"].some((k) => k in o);
    return { pass: direct.status === 403 && record.status === 200 && !leaked(record.data) && Boolean(row) && !leaked(row), detail: `${direct.status} record=${record.status} leaked=${leaked(record.data)}/${leaked(row)}` };
  });
  await check("Background", "the employee reads their own, and can't change the rest", async () => {
    const mine = await call("GET", "/employees/me/background", emp2.token);
    const put = await call("PUT", `/employees/${emp2.id}/background`, emp2.token, { background: bg({ isFresher: true }) });
    return { pass: mine.status === 200 && mine.data.background.education[0].course === "B.Com" && mine.data.canEdit === false && mine.data.canEditContacts === true && put.status === 403, detail: `${mine.status} / ${put.status}` };
  });
  await check("Background", "the employee updates their emergency contacts; checked; HR is told without the details", async () => {
    const bad = await call("PUT", "/employees/me/emergency-contacts", emp2.token, { emergencyContacts: [{ name: "Arjun Rao", relation: "Brother", phone: "12345", address: "4 Hill Street, Pune" }] });
    const ok = await call("PUT", "/employees/me/emergency-contacts", emp2.token, { emergencyContacts: [{ name: "Arjun Rao", relation: "Other", relationOther: "Cousin", phone: "9000012345", address: "4 Hill Street, Pune" }] });
    const after = await call("GET", `/employees/${emp2.id}/background`, hr);
    let told = [];
    for (let i = 0; i < 10 && !told.length; i += 1) {
      told = ((await call("GET", "/notifications", hr)).data?.notifications || []).filter((n) => n.type === "EMPLOYEE_CONTACTS_UPDATED" && n.message.includes(`EMP${RUN}`));
      if (!told.length) await new Promise((resolve) => setTimeout(resolve, 300));
    }
    return {
      pass: bad.status === 400 && Boolean(bad.data?.fields?.["background.emergencyContacts.0.phone"]) && ok.status === 200 && after.data?.background?.emergencyContacts?.[0]?.relationOther === "Cousin" && after.data.background.employmentHistory[0].company === "Acme Pvt Ltd" && told.length === 1 && !/Arjun|9000012345/.test(told[0].message),
      detail: `${bad.status} / ${ok.status} rel=${after.data?.background?.emergencyContacts?.[0]?.relationOther} co=${after.data?.background?.employmentHistory?.[0]?.company} told=${told.length} ${told[0]?.message || ""}`,
    };
  });
  await check("Background", "HR uploads an experience letter and links it; marking fresher clears employers and references", async () => {
    const form = new FormData();
    form.append("documents", new Blob(["%PDF-1.4\n%letter\n"], { type: "application/pdf" }), "letter.pdf");
    form.append("kind", "experienceLetter");
    const up = await fetch(API + `/employees/${bgEmp}/background/documents`, { method: "POST", headers: { Authorization: `Bearer ${hr}` }, body: form });
    const doc = (await up.json().catch(() => ({})))?.document;
    const linked = await call("PUT", `/employees/${bgEmp}/background`, hr, { background: bg({ employmentHistory: [{ ...bg().employmentHistory[0], experienceLetter: doc?._id }] }) });
    const fresher = await call("PUT", `/employees/${bgEmp}/background`, hr, { background: bg({ isFresher: true }) });
    return {
      pass: up.status === 201 && doc?.documentType === "Experience Letter" && linked.status === 200 && String(linked.data.background.employmentHistory[0].experienceLetter) === String(doc._id) && fresher.status === 200 && fresher.data.background.employmentHistory.length === 0 && fresher.data.background.references.length === 0,
      detail: `${up.status} / ${linked.status} / ${fresher.status}`,
    };
  });
  await check("Background", "the record's own save can't overwrite them (old fields ignored)", async () => {
    const before = (await Employee.findById(bgEmp).lean()).education.length;
    const form = new FormData();
    form.append("education", JSON.stringify([]));
    form.append("emergencyContact", JSON.stringify({ name: "Overwrite", phone: "9999999999" }));
    const res = await fetch(API + `/employees/${bgEmp}`, { method: "PUT", headers: { Authorization: `Bearer ${hr}` }, body: form });
    const after = await Employee.findById(bgEmp).lean();
    return { pass: res.status === 200 && before === 1 && after.education.length === 1 && after.emergencyContact?.name !== "Overwrite", detail: `${res.status} education ${before} -> ${after.education.length}` };
  });

  // ---------- Education tabs, certifications, the resume ----------
  const tabs = (extra = {}) =>
    bg({
      education: [
        { level: "Secondary Education", boardOrUniversity: "CBSE", institution: "Kendriya Vidyalaya", passingYear: "2011", marksType: "percentage", marks: "88", rollNumber: "1234567" },
        { level: "Higher Education", stream: "Commerce", boardOrUniversity: "CBSE", institution: "Kendriya Vidyalaya", passingYear: "2013" },
        { level: "Graduate", course: "B.Com", institution: "Example College", boardOrUniversity: "Example University", passingYear: "2016" },
        { level: "Post Doctorate", course: "Public finance", institution: "Example Institute", fromYear: "2023", passingYear: "2025" },
      ],
      certifications: [{ name: "Certified Payroll Professional", issuedBy: "Example Payroll Board", issueDate: "2024-05-10", validUntil: "2027-05-09", number: "cpp-2024-77" }],
      ...extra,
    });
  const pdf = (name, body = "%PDF-1.4\n%x\n") => {
    const form = new FormData();
    form.append("documents", new Blob([body], { type: "application/pdf" }), name);
    return form;
  };
  const putFile = async (path, token, form, method = "PUT") => {
    const res = await fetch(API + path, { method, headers: { Authorization: `Bearer ${token}` }, body: form });
    return { status: res.status, data: await res.json().catch(() => ({})) };
  };
  // Whether a stored file is there (the stream opened is closed unread).
  const stored = async (name) => {
    if (!name) return false;
    const found = await getFileStore().open(EMPLOYEE_AREA, name);
    found?.stream?.destroy?.();
    return Boolean(found);
  };
  const resumesOf = async (id) => ((await Employee.findById(id).select("documents").lean())?.documents || []).filter((d) => d.documentType === "Resume");

  await check("Education tabs", "levels stored as before (High School keeps its name as the course), stream, from/to years; certifications encrypted", async () => {
    const r = await call("PUT", `/employees/${bgEmp}/background`, hr, { background: tabs() });
    const saved = await Employee.findById(bgEmp).select("+backgroundData education").lean();
    const byLevel = Object.fromEntries((saved?.education || []).map((q) => [q.level, q]));
    const cert = r.data?.background?.certifications?.[0];
    return {
      pass: r.status === 200 && byLevel["Secondary Education"]?.qualification === "High School" && byLevel["Higher Education"]?.stream === "Commerce" && byLevel["Post Doctorate"]?.fromYear === 2023 && byLevel["Post Doctorate"]?.passingYear === 2025 && cert?.number === "CPP-2024-77" && !/Payroll Professional|CPP-2024/.test(saved.backgroundData || ""),
      detail: `${msg(r)} levels=${Object.keys(byLevel).join(",")}`,
    };
  });
  await check("Education tabs", "checks: issue date not in the future, valid until not before it, to year not before from year, stream from the list", async () => {
    const r = await call("PUT", `/employees/${bgEmp}/background`, hr, {
      background: tabs({
        education: [{ level: "Higher Education", stream: "Medicine", institution: "DAV School", passingYear: "2013" }, { level: "Post Doctorate", course: "Public finance", institution: "Example Institute", fromYear: "2024", passingYear: "2023" }],
        certifications: [{ name: "Certified Payroll Professional", issuedBy: "Example Payroll Board", issueDate: "2999-01-01" }, { name: "Excel Expert", issuedBy: "Example Board", issueDate: "2024-05-10", validUntil: "2024-05-01" }],
      }),
    });
    const e = r.data?.fields || {};
    return {
      pass: r.status === 400 && /future/.test(e["background.certifications.0.issueDate"] || "") && /before the issue date/.test(e["background.certifications.1.validUntil"] || "") && /before the from year/.test(e["background.education.1.passingYear"] || "") && Boolean(e["background.education.0.stream"]),
      detail: msg(r),
    };
  });
  await check("Education tabs", "a certification's file: uploaded as Certification and linked", async () => {
    const form = pdf("cpp.pdf");
    form.append("kind", "certification");
    const up = await putFile(`/employees/${bgEmp}/background/documents`, hr, form, "POST");
    const doc = up.data?.document;
    const linked = await call("PUT", `/employees/${bgEmp}/background`, hr, { background: tabs({ certifications: [{ ...tabs().certifications[0], file: doc?._id }] }) });
    return { pass: up.status === 201 && doc?.documentType === "Certification" && String(linked.data?.background?.certifications?.[0]?.file) === String(doc?._id), detail: `${up.status} / ${msg(linked)}` };
  });
  await check("Education tabs", "education not applicable: nothing of it stored; certifications kept; turned off again", async () => {
    const na = await call("PUT", `/employees/${bgEmp}/background`, hr, { background: tabs({ educationNotApplicable: true }) });
    const saved = await Employee.findById(bgEmp).select("education").lean();
    const back = await call("PUT", `/employees/${bgEmp}/background`, hr, { background: tabs() });
    return {
      pass: na.status === 200 && na.data.background.educationNotApplicable === true && saved.education.length === 0 && na.data.background.certifications.length === 1 && back.status === 200 && back.data.background.education.length === 4,
      detail: `${msg(na)} education=${saved?.education?.length} / ${back.status}`,
    };
  });
  await check("Resume", "HR: a new resume replaces the old one; the old file is removed from the store; counted in storage", async () => {
    const usedBefore = (await call("GET", "/storage/usage", hr)).data?.usedBytes ?? 0;
    const first = await putFile(`/employees/${bgEmp}/resume`, hr, pdf("cv-2024.pdf", "%PDF-1.4\n" + "a".repeat(2000)));
    const [oldDoc] = await resumesOf(bgEmp);
    const second = await putFile(`/employees/${bgEmp}/resume`, hr, pdf("cv-2026.pdf"));
    const now = await resumesOf(bgEmp);
    const oldGone = Boolean(oldDoc?.filename) && !(await stored(oldDoc.filename));
    const newThere = await stored(now[0]?.filename);
    const view = await call("GET", `/employees/${bgEmp}/background`, hr);
    const usedAfter = (await call("GET", "/storage/usage", hr)).data?.usedBytes ?? 0;
    return {
      pass: first.status === 200 && second.status === 200 && now.length === 1 && now[0].originalName === "cv-2026.pdf" && oldGone && newThere && view.data?.resume?.originalName === "cv-2026.pdf" && view.data.canEditResume === true && usedAfter > usedBefore,
      detail: `${first.status}/${second.status} resumes=${now.length} oldGone=${oldGone} newThere=${newThere} used ${usedBefore}->${usedAfter}`,
    };
  });
  await check("Resume", "not a general document any more: the record's own save refuses it", async () => {
    const form = pdf("cv.pdf");
    form.append("documentTypes", JSON.stringify(["Resume"]));
    const r = await putFile(`/employees/${bgEmp}`, hr, form);
    return { pass: r.status === 400 && /Resume/.test(r.data?.message || "") && (await resumesOf(bgEmp)).length === 1, detail: `${r.status} ${r.data?.message || ""}` };
  });
  await check("Resume", "a non-PDF/image is refused", async () => {
    const form = new FormData();
    form.append("documents", new Blob(["plain"], { type: "text/plain" }), "cv.txt");
    const r = await putFile(`/employees/${bgEmp}/resume`, hr, form);
    return { pass: r.status === 400, detail: `${r.status} ${r.data?.message || ""}` };
  });
  await check("Resume", "the employee replaces and opens their own; HR is told without the file name; never someone else's", async () => {
    const mine = await putFile("/employees/me/resume", emp2.token, pdf("emp-private-cv.pdf"));
    const open = await fetch(API + "/employees/me/resume", { headers: { Authorization: `Bearer ${emp2.token}` } });
    const other = await putFile(`/employees/${bgEmp}/resume`, emp2.token, pdf("x.pdf"));
    let told = [];
    for (let i = 0; i < 10 && !told.length; i += 1) {
      told = ((await call("GET", "/notifications", hr)).data?.notifications || []).filter((n) => n.title === "Resume updated" && n.message.includes(`EMP${RUN}`));
      if (!told.length) await new Promise((resolve) => setTimeout(resolve, 300));
    }
    return {
      pass: mine.status === 200 && open.status === 200 && /pdf/.test(open.headers.get("content-type") || "") && other.status === 403 && told.length === 1 && !/emp-private-cv/.test(told[0].message),
      detail: `${mine.status} open=${open.status} other=${other.status} told=${told.length}`,
    };
  });
  await check("Resume", "a manager sees no resume, certificate or certification in the report's record", async () => {
    const view = await call("GET", `/employees/${emp2.id}`, mgr.token);
    const types = (view.data?.documents || view.data?.employee?.documents || []).map((d) => d.documentType);
    const bgView = await call("GET", `/employees/${emp2.id}/background`, mgr.token);
    return { pass: view.status === 200 && !types.some((t) => ["Resume", "Certification", "Qualification Certificate", "Experience Letter"].includes(t)) && bgView.status === 403, detail: `${view.status} types=${types.join(",")} bg=${bgView.status}` };
  });
  await check("Resume", "the employee removes their own: record and file gone; removing again is 404", async () => {
    const [doc] = await resumesOf(emp2.id);
    const del = await call("DELETE", "/employees/me/resume", emp2.token);
    const again = await call("DELETE", "/employees/me/resume", emp2.token);
    const fileGone = Boolean(doc?.filename) && !(await stored(doc.filename));
    return { pass: del.status === 200 && again.status === 404 && (await resumesOf(emp2.id)).length === 0 && fileGone, detail: `${del.status} / ${again.status} fileGone=${fileGone}` };
  });
}

// ---------- Monthly EL job ----------
await check("EL job", "credits new joiners from the policy start", async () => {
  const out = await runMonthlyCreditJob({});
  const r = await call("GET", "/leave-balances/me", emp2.token);
  return { pass: balanceOf(r.data, "EL") === EXPECTED_EL, detail: `credits=${out.credits} EL=${balanceOf(r.data, "EL")}` };
});
await check("EL job", "second run credits nothing (idempotent)", async () => {
  const out = await runMonthlyCreditJob({});
  return { pass: out.credits === 0, detail: `credits=${out.credits}` };
});

// ---------- Leave apply / approve / cancel ----------
await check("Leave", "preview: 2 EL days fully paid", async () => {
  const r = await call("GET", `/leaves/preview?leaveType=EL&startDate=${D(0)}&endDate=${D(1)}`, emp);
  return expect(r, 200, (d) => d.paidDays === 2 && d.lopDays === 0);
});
await check("Leave", "preview: beyond balance becomes LOP", async () => {
  const r = await call("GET", `/leaves/preview?leaveType=EL&startDate=${D(0)}&endDate=${D(27)}`, emp);
  return { pass: r.status === 200 && r.data.paidDays === EXPECTED_EL && r.data.lopDays > 0, detail: `${msg(r)} paid=${r.data?.paidDays} lop=${r.data?.lopDays}` };
});
await check("Leave", "preview: SL is always unpaid", async () => {
  const r = await call("GET", `/leaves/preview?leaveType=SL&startDate=${D(0)}&endDate=${D(0)}`, emp);
  return expect(r, 200, (d) => d.paidDays === 0 && d.lopDays === 1);
});
await check("Leave", "no sandwich: a Sunday inside the range isn't counted", async () => {
  const r = await call("GET", `/leaves/preview?leaveType=EL&startDate=${D(5)}&endDate=${D(7)}`, emp);
  return { pass: r.status === 200 && r.data.requestedDays === 2, detail: `${msg(r)} days=${r.data?.requestedDays}` };
});

let empLeave;
await check("Leave", "employee applies (2 EL days)", async () => {
  const r = await call("POST", "/leaves", emp, { leaveType: "EL", startDate: D(0), endDate: D(1), reason: "Family function" });
  empLeave = leaveId(r);
  return expect(r, 201);
});
await check("Leave", "outsider employee can't approve", async () => expect(await call("PATCH", `/leaves/${empLeave}/approve`, outsider.token, {}), 403));
await check("Leave", "manager can't approve outside their team", async () => expect(await call("PATCH", `/leaves/${empLeave}/approve`, mgr.token, {}), 403));
await check("Leave", "HR approves an employee's leave", async () => expect(await call("PATCH", `/leaves/${empLeave}/approve`, hr, {}), 200));
await check("Balances", "EL debited on approval (2 days)", async () => {
  const r = await call("GET", "/leave-balances/me", emp);
  return { pass: balanceOf(r.data, "EL") === EXPECTED_EL - 2, detail: `EL=${balanceOf(r.data, "EL")}` };
});
await check("Notifications", "applicant notified of approval; sees only their own", async () => {
  const r = await call("GET", "/notifications", emp);
  const list = r.data?.notifications || [];
  const own = list.every((n) => String(n.recipient) === String(seededEmp.user));
  return { pass: r.status === 200 && list.some((n) => n.type === "LEAVE_APPROVED") && own, detail: `${r.status} ${list.map((n) => n.type).join(",")}` };
});
await check("Leave", "employee cancels approved future leave", async () => expect(await call("PATCH", `/leaves/${empLeave}/cancel`, emp, {}), 200));
await check("Balances", "cancel reverses the ledger", async () => {
  const r = await call("GET", "/leave-balances/me", emp);
  return { pass: balanceOf(r.data, "EL") === EXPECTED_EL, detail: `EL=${balanceOf(r.data, "EL")}` };
});
await check("Leave", "cancelling twice is refused", async () => {
  const r = await call("PATCH", `/leaves/${empLeave}/cancel`, emp, {});
  return { pass: r.status >= 400 && r.status < 500, detail: msg(r) };
});

let teamLeave;
await check("Leave", "report applies", async () => {
  const r = await call("POST", "/leaves", emp2.token, { leaveType: "EL", startDate: D(2), endDate: D(2), reason: "Personal work" });
  teamLeave = leaveId(r);
  return expect(r, 201);
});
await check("Leave", "manager sees it in the team list", async () => {
  const r = await call("GET", "/leaves", mgr.token);
  return expect(r, 200, (d) => (Array.isArray(d) ? d : d.leaves || []).some((l) => l._id === teamLeave));
});
await check("Leave", "manager approves their report", async () => expect(await call("PATCH", `/leaves/${teamLeave}/approve`, mgr.token, {}), 200));
await check("Leave", "employee can't list everyone's leave", async () => expect(await call("GET", "/leaves", emp), 403));

// HR's own leave, no manager: another HR user approves, never themselves.
let hrLeave;
await check("HR own leave", "HR applies (no manager)", async () => {
  const r = await call("POST", "/leaves", hr, { leaveType: "EL", startDate: D(3), endDate: D(3), reason: "Own leave test" });
  hrLeave = leaveId(r);
  return expect(r, 201);
});
await check("HR own leave", "HR can't approve their own leave", async () => expect(await call("PATCH", `/leaves/${hrLeave}/approve`, hr, {}), 403));
await check("HR own leave", "another HR user approves", async () => expect(await call("PATCH", `/leaves/${hrLeave}/approve`, hr2.token, {}), 200));
await check("HR own leave", "HR sees it in My leave and cancels it", async () => {
  const mine = await call("GET", "/leaves/me", hr);
  const cancel = await call("PATCH", `/leaves/${hrLeave}/cancel`, hr, {});
  return { pass: mine.status === 200 && cancel.status === 200, detail: `me ${mine.status}, cancel ${msg(cancel)}` };
});

// HR's own leave with a manager: only the manager chain approves.
let hrLeave2;
await check("HR own leave", "HR with a manager applies", async () => {
  const set = await call("PUT", `/employees/${hrEmployee._id}`, hr, { manager: mgr.id });
  if (set.status !== 200) await Employee.updateOne({ _id: hrEmployee._id }, { $set: { manager: mgr.id } });
  const r = await call("POST", "/leaves", hr, { leaveType: "EL", startDate: D(4), endDate: D(4), reason: "Own leave test 2" });
  hrLeave2 = leaveId(r);
  return { pass: r.status === 201, detail: `set manager via API: ${set.status}; apply ${msg(r)}` };
});
await check("HR own leave", "another HR user can't approve (has a manager)", async () => expect(await call("PATCH", `/leaves/${hrLeave2}/approve`, hr2.token, {}), 403));
await check("HR own leave", "their manager approves", async () => expect(await call("PATCH", `/leaves/${hrLeave2}/approve`, mgr.token, {}), 200));
await call("PATCH", `/leaves/${hrLeave2}/cancel`, hr, {});
await Employee.updateOne({ _id: hrEmployee._id }, { $set: { manager: null } });

// ---------- Balances views ----------
await check("Balances", "manager sees only their team", async () => {
  const r = await call("GET", "/leave-balances", mgr.token);
  const ids = (r.data?.rows || []).map((row) => String(row.employee?._id));
  return { pass: r.status === 200 && ids.includes(emp2.id) && !ids.includes(outsider.id) && r.data.canAdjust === false, detail: `${r.status} n=${ids.length} canAdjust=${r.data?.canAdjust}` };
});
await check("Balances", "HR sees everyone and can adjust", async () => {
  const r = await call("GET", "/leave-balances", hr);
  return { pass: r.status === 200 && r.data.canAdjust === true, detail: `${r.status} canAdjust=${r.data?.canAdjust}` };
});
await check("Balances", "employee can't list balances", async () => expect(await call("GET", "/leave-balances", emp), 403));
await check("Balances", "HR adjusts CL +1 with a reason", async () =>
  expect(await call("POST", `/leave-balances/${outsider.id}/adjust`, hr, { leaveType: "CL", days: 1, reason: "Opening comp-off balance" }), 201));
await check("Balances", "adjustment without a reason is refused", async () =>
  expect(await call("POST", `/leave-balances/${outsider.id}/adjust`, hr, { leaveType: "CL", days: 1 }), 400));
await check("Balances", "manager can't adjust", async () =>
  expect(await call("POST", `/leave-balances/${emp2.id}/adjust`, mgr.token, { leaveType: "CL", days: 1, reason: "Should fail" }), 403));
await check("Balances", "ledger shows the adjustment", async () => {
  const r = await call("GET", `/leave-balances/${outsider.id}/ledger`, hr);
  return { pass: r.status === 200 && JSON.stringify(r.data).includes("Opening comp-off balance"), detail: msg(r) };
});

// ---------- Comp-off ----------
const at = (date, hhmm) => new Date(`${date}T${hhmm}:00+05:30`);
await Attendance.create({
  employee: outsider.id,
  date: lastSunday,
  checkInAt: at(lastSunday, "09:30"),
  checkOutAt: at(lastSunday, "18:30"),
  totalMinutes: 540,
  workingMinutes: 540,
  status: "Present",
  flags: ["worked_on_off_day"],
  offDayReason: "weekly_off",
});
await check("Comp-off", "full day on a Sunday credits 1 CL", async () => {
  const out = await runCompOffCreditJob({ since: addDays(lastSunday, -1) });
  const r = await call("GET", "/leave-balances/me", outsider.token);
  return { pass: balanceOf(r.data, "CL") === 2, detail: `job credits=${out.credits}; CL=${balanceOf(r.data, "CL")} (1 adjusted + 1 earned)` };
});
await check("Comp-off", "rerun credits nothing", async () => {
  const out = await runCompOffCreditJob({ since: addDays(lastSunday, -1) });
  return { pass: out.credits === 0, detail: `credits=${out.credits}` };
});
await check("Comp-off", "corrected down to Half day: not debited, HR notified once", async () => {
  await Attendance.updateOne({ employee: outsider.id, date: lastSunday }, { $set: { status: "Half Day" } });
  const first = await runCompOffCreditJob({ since: addDays(lastSunday, -1) });
  const second = await runCompOffCreditJob({ since: addDays(lastSunday, -1) });
  const bal = await call("GET", "/leave-balances/me", outsider.token);
  const inbox = await call("GET", "/notifications", hr);
  const mismatches = (inbox.data?.notifications || []).filter((n) => n.type === "COMP_OFF_MISMATCH" && String(n.attendance?._id || n.attendance) && n.data?.employeeCode === `OUT${RUN}`);
  return {
    pass: balanceOf(bal.data, "CL") === 2 && first.notified === 1 && second.notified === 0 && mismatches.length === 1,
    detail: `CL=${balanceOf(bal.data, "CL")} notified ${first.notified}/${second.notified}, in HR inbox ${mismatches.length}`,
  };
});
await check("Comp-off", "employee doesn't see the HR mismatch notification", async () => {
  const r = await call("GET", "/notifications", outsider.token);
  return { pass: r.status === 200 && !(r.data.notifications || []).some((n) => n.type === "COMP_OFF_MISMATCH"), detail: r.status };
});

// ---------- Full-day request ----------
await Attendance.create({
  employee: emp2.id,
  date: HALF_DAY,
  checkInAt: at(HALF_DAY, "09:30"),
  checkOutAt: at(HALF_DAY, "15:00"),
  totalMinutes: 330,
  workingMinutes: 330,
  status: "Half Day",
});
let fullDay;
await check("Full-day", "employee requests full day for a Half day", async () => {
  const r = await call("POST", "/attendance/regularisations", emp2.token, { type: "full_day", date: HALF_DAY, reason: "Client visit in the afternoon" });
  fullDay = r.data?._id;
  return expect(r, 201);
});
await check("Full-day", "manager can't approve (HR only)", async () =>
  expect(await call("PATCH", `/attendance/regularisations/${fullDay}/review`, mgr.token, { status: "Approved" }), 403));
await check("Full-day", "HR approves -> Full day, flagged", async () => {
  const r = await call("PATCH", `/attendance/regularisations/${fullDay}/review`, hr, { status: "Approved", note: "Confirmed" });
  const day = await Attendance.findOne({ employee: emp2.id, date: HALF_DAY }).lean();
  return { pass: r.status === 200 && day.status === "Present" && day.flags.includes("full_day_approved"), detail: `${msg(r)} status=${day.status} flags=${day.flags}` };
});
await check("Full-day", "request on a full day is refused", async () => {
  const r = await call("POST", "/attendance/regularisations", emp2.token, { type: "full_day", date: HALF_DAY, reason: "Again please" });
  return { pass: r.status === 400 || r.status === 409, detail: msg(r) };
});

// ---------- Regularisation (times) ----------
let reg;
await check("Regularisation", "employee asks to set times for a missed day", async () => {
  const r = await call("POST", "/attendance/regularisations", emp2.token, { date: MISSED_DAY, checkIn: "09:30", checkOut: "18:30", reason: "Forgot to check in" });
  reg = r.data?._id;
  return expect(r, 201);
});
await check("Regularisation", "duplicate pending request -> 409", async () =>
  expect(await call("POST", "/attendance/regularisations", emp2.token, { date: MISSED_DAY, checkIn: "09:30", checkOut: "18:30", reason: "Forgot to check in" }), 409));
await check("Regularisation", "outsider manager-less employee can't review", async () =>
  expect(await call("PATCH", `/attendance/regularisations/${reg}/review`, outsider.token, { status: "Approved" }), 403));
await check("Regularisation", "manager approves -> attendance created", async () => {
  const r = await call("PATCH", `/attendance/regularisations/${reg}/review`, mgr.token, { status: "Approved" });
  const day = await Attendance.findOne({ employee: emp2.id, date: MISSED_DAY }).lean();
  return { pass: r.status === 200 && day && day.status === "Present", detail: `${msg(r)} status=${day?.status}` };
});
await check("Regularisation", "today can't be regularised", async () =>
  expect(await call("POST", "/attendance/regularisations", emp2.token, { date: TODAY, checkIn: "09:30", checkOut: "18:30", reason: "Today please" }), 400));

// ---------- Check-in today (flagged only on a weekly off) ----------
const offToday = isWeeklyOff(TODAY);
await check("Attendance", `check-in today (${offToday ? "weekly off: flagged" : "working day: not flagged"})`, async () => {
  const r = await call("POST", "/attendance/check-in", emp2.token, {});
  const day = await Attendance.findOne({ employee: emp2.id, date: TODAY }).lean();
  return { pass: (r.status === 201 || r.status === 200) && Boolean(day?.flags?.includes("worked_on_off_day")) === offToday, detail: `${msg(r)} flags=${day?.flags} reason=${day?.offDayReason}` };
});

// ---------- Holidays ----------
let holidayId;
await check("Holidays", "HR creates a company holiday", async () => {
  const r = await call("POST", "/holidays", hr, { name: "Smoke holiday", date: HOLIDAY, company: companyId });
  holidayId = r.data?._id || r.data?.holiday?._id;
  return expect(r, 201);
});
await check("Holidays", "list includes it", async () => {
  const r = await call("GET", `/holidays?year=${HOLIDAY.slice(0, 4)}`, hr);
  return { pass: r.status === 200 && JSON.stringify(r.data).includes(holidayId), detail: msg(r) };
});
await check("Holidays", "employee can't create", async () => expect(await call("POST", "/holidays", emp, { name: "X", date: D(16), company: companyId }), 403));
await check("Holidays", "invalid date -> 400 with field error", async () => {
  const r = await call("POST", "/holidays", hr, { name: "Bad", date: "2026-13-40", company: companyId });
  return expect(r, 400, (d) => d.errors?.date || d.fields?.date || /date/i.test(d.message));
});
await check("Holidays", "leave over the holiday doesn't count it", async () => {
  const r = await call("GET", `/leaves/preview?leaveType=EL&startDate=${D(14)}&endDate=${D(16)}`, emp2.token);
  return { pass: r.status === 200 && r.data.requestedDays === 2, detail: `${msg(r)} days=${r.data?.requestedDays}` };
});
await check("Holidays", "HR updates it", async () => expect(await call("PUT", `/holidays/${holidayId}`, hr, { name: "Smoke holiday (renamed)", date: HOLIDAY, company: companyId }), 200));

// One holiday for several companies: one record each, sharing a group.
const GROUP_DAY = D(22);
const company = async (name) => {
  const r = await call("POST", "/organization/companies", hr, { name: `${name} ${RUN} Pvt Ltd`, entityType: "private_limited", workingDays: [1, 2, 3, 4, 5, 6] });
  return r.data?.company?._id;
};
const companyB = await company("Smoke B");
const companyC = await company("Smoke C");
const companyOff = await company("Smoke Off");
await call("PATCH", `/organization/companies/${companyOff}/status`, hr, { isActive: false });
let groupHolidayId;
await check("Holidays", "one holiday for 2 companies: both created, one group", async () => {
  const r = await call("POST", "/holidays", hr, { name: "Smoke group day", date: GROUP_DAY, companyIds: [companyId, companyB] });
  groupHolidayId = r.data?.created?._id;
  return expect(r, 201, (d) => d.createdCount === 2 && d.skipped?.length === 0 && Boolean(d.groupId) && d.created?.companies?.length === 2);
});
await check("Holidays", "the same again: every company skipped -> 409 with reasons", async () =>
  expect(await call("POST", "/holidays", hr, { name: "Smoke group day", date: GROUP_DAY, companyIds: [companyId, companyB] }), 409, (d) =>
    d.createdCount === 0 && d.skipped?.length === 2 && d.skipped.every((item) => /already has/.test(item.reason))));
await check("Holidays", "a clash skips only that company; the others are created", async () =>
  expect(await call("POST", "/holidays", hr, { name: "Smoke group day", date: GROUP_DAY, companyIds: [companyId, companyB, companyC] }), 201, (d) =>
    d.createdCount === 1 && d.created?.companies?.[0]?._id === companyC && d.skipped?.length === 2));
await check("Holidays", "regional holidays for different states on one date don't clash", async () => {
  const day = D(23);
  await call("POST", "/holidays", hr, { name: "Smoke Onam", date: day, companyIds: [companyB], states: ["Kerala"] });
  return expect(await call("POST", "/holidays", hr, { name: "Smoke Bonalu", date: day, companyIds: [companyB], states: ["Telangana"] }), 201, (d) => d.createdCount === 1);
});
await check("Holidays", "an inactive company can't be picked", async () =>
  expect(await call("POST", "/holidays", hr, { name: "Smoke off", date: D(24), companyIds: [companyB, companyOff] }), 400, (d) => Boolean(d.fields?.companyIds)));
await check("Holidays", "no company selected -> 400 on companyIds", async () =>
  expect(await call("POST", "/holidays", hr, { name: "Smoke none", date: D(24), companyIds: [] }), 400, (d) => Boolean(d.fields?.companyIds)));
await check("Holidays", "employee can't create for several companies", async () =>
  expect(await call("POST", "/holidays", emp, { name: "X", date: D(24), companyIds: [companyId, companyB] }), 403));
await check("Holidays", "the list shows the group once, with its 2 companies; the company filter keeps the group whole", async () => {
  const all = await call("GET", `/holidays?year=${GROUP_DAY.slice(0, 4)}`, hr);
  const rows = (all.data?.items || []).filter((item) => item.name === "Smoke group day" && item.date === GROUP_DAY);
  const group = rows.find((item) => item.holidayIds?.includes(groupHolidayId));
  const filtered = await call("GET", `/holidays?year=${GROUP_DAY.slice(0, 4)}&company=${companyB}`, hr);
  const inFilter = (filtered.data?.items || []).find((item) => item.holidayIds?.includes(groupHolidayId));
  return { pass: group?.groupSize === 2 && inFilter?.companies?.length === 2, detail: `group=${group?.groupSize} filtered=${inFilter?.companies?.length}` };
});
await check("Holidays", "edit all companies of the group", async () =>
  expect(await call("PUT", `/holidays/${groupHolidayId}?scope=group`, hr, { name: "Smoke group day (renamed)" }), 200, (d) => d.updatedCount === 2 && d.groupSize === 2));
await check("Holidays", "edit only one company: it leaves the group", async () => {
  const list = await call("GET", `/holidays?year=${GROUP_DAY.slice(0, 4)}&company=${companyB}`, hr);
  const row = (list.data?.items || []).find((item) => item.holidayIds?.includes(groupHolidayId));
  const other = row?.companies?.find((item) => item._id === companyB)?.holidayId;
  const r = await call("PUT", `/holidays/${other}?scope=one`, hr, { description: "Only B" });
  const after = await call("GET", `/holidays?year=${GROUP_DAY.slice(0, 4)}`, hr);
  const rowB = (after.data?.items || []).find((item) => item.holidayIds?.includes(other));
  return { pass: r.status === 200 && rowB?.groupSize === 1 && rowB?.description === "Only B", detail: `${msg(r)} groupSize=${rowB?.groupSize}` };
});
await check("Holidays", "delete the whole group", async () => {
  const r = await call("DELETE", `/holidays/${groupHolidayId}?scope=group`, hr);
  return expect(r, 200, (d) => d.deletedCount === 1);
});

// ---------- Shifts ----------
let shiftId;
await check("Shifts", "HR creates a shift", async () => {
  const r = await call("POST", "/shifts", hr, { name: `General ${RUN}`, code: `G${RUN}`.toUpperCase(), company: companyId, startTime: "09:30", endTime: "18:30" });
  shiftId = r.data?._id || r.data?.shift?._id;
  return expect(r, 201);
});
await check("Shifts", "end before start (not night) -> 400", async () =>
  expect(await call("POST", "/shifts", hr, { name: "Bad", company: companyId, startTime: "18:00", endTime: "09:00" }), 400));
await check("Shifts", "list for the company includes it", async () => expect(await call("GET", `/shifts?company=${companyId}`, hr), 200, (d) => JSON.stringify(d).includes(shiftId)));
await check("Shifts", "list without a company -> 400", async () => expect(await call("GET", "/shifts", hr), 400));
await check("Shifts", "assign an employee", async () => expect(await call("PUT", `/shifts/${shiftId}/assignments`, hr, { employeeIds: [outsider.id] }), 200));
await check("Shifts", "assignments show the employee", async () => {
  const r = await call("GET", `/shifts/${shiftId}/assignments`, hr);
  return { pass: r.status === 200 && JSON.stringify(r.data).includes(outsider.id), detail: msg(r) };
});
await check("Shifts", "employee can't create", async () => expect(await call("POST", "/shifts", emp, { name: "X", company: companyId, startTime: "09:30", endTime: "18:30" }), 403));

// ---------- LOP feed, re-evaluation, audit ----------
await check("LOP feed", `this month (${MONTH})`, async () => {
  const r = await call("GET", `/leave-policy/lop?month=${MONTH}`, hr);
  return { pass: r.status === 200, detail: `${msg(r)} rows=${(r.data?.employees || r.data?.rows || []).length}` };
});
await check("LOP feed", "invalid month -> 400", async () => expect(await call("GET", "/leave-policy/lop?month=2026-13", hr), 400));
await check("Re-evaluation", "preview", async () => expect(await call("GET", "/leave-policy/reevaluation", hr), 200));
await check("Audit", "leave audit lists backfill and adjustment", async () => {
  const r = await call("GET", "/leave-policy/audit", hr);
  const text = JSON.stringify(r.data);
  return { pass: r.status === 200 && text.includes("balance_adjusted") && text.includes("policy_start_set"), detail: r.status };
});

// ====================================================================
// Day 4 follow-ups: night shift, early departure, HR manual entry,
// reports, optional holidays, promotion / correction / locked fields,
// exit clearance with a held DSC, rejoin, and a 2-level approval chain.
// ====================================================================

// The raw response (CSV exports).
const callRaw = async (path, token) => {
  const res = await fetch(API + path, { headers: { Authorization: `Bearer ${token}` } });
  return { status: res.status, type: res.headers.get("content-type") || "", text: await res.text() };
};
const istClock = () => {
  const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false })
    .format(new Date())
    .split(":")
    .map(Number);
  return (h % 24) * 60 + m;
};
const hhmm = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
// A shift ending about an hour from now (23:59 at the latest), so checking
// out now is an early departure whatever time the smoke test runs.
const SOON = hhmm(Math.min(istClock() + 60, 23 * 60 + 59));
const snapshot = (fields) => ({ name: "Smoke", startTime: "09:00", endTime: SOON, graceMinutes: 15, halfDayMinutes: 240, fullDayMinutes: 480, maxBreakMinutes: 60, isNightShift: false, ...fields });
const YESTERDAY = addDays(TODAY, -1);

// ---------- Night shift and early departure ----------
const night = await createEmployee("night", "employee");
await Attendance.create({
  employee: night.id,
  date: YESTERDAY,
  checkInAt: at(YESTERDAY, "22:00"),
  status: "Present",
  shiftSnapshot: snapshot({ name: "Smoke night", startTime: "22:00", isNightShift: true }),
});
await check("Night shift", "check-out this morning closes last night's shift (yesterday's record)", async () => {
  const r = await call("POST", "/attendance/check-out", night.token, {});
  return expect(r, 200, (d) => d.record?.date === YESTERDAY && Boolean(d.record?.checkOutAt));
});
await check("Night shift", "no open shift left: a second check-out is refused", async () => {
  const r = await call("POST", "/attendance/check-out", night.token, {});
  return { pass: r.status === 400 || r.status === 409, detail: msg(r) };
});

const early = await createEmployee("early", "employee");
await Attendance.create({
  employee: early.id,
  date: TODAY,
  checkInAt: new Date(Date.now() - 2 * 3600e3),
  status: "Present",
  shiftSnapshot: snapshot(),
});
await check("Early departure", `check-out before the shift ends (${SOON}) is flagged`, async () => {
  const r = await call("POST", "/attendance/check-out", early.token, {});
  return expect(r, 200, (d) => d.attendanceSummary?.earlyDepartureMinutes > 0 && d.record?.flags?.includes("left_early"));
});
await check("Early departure", "shown in own history", async () => {
  const r = await call("GET", `/attendance/me?month=${MONTH}`, early.token);
  return { pass: r.status === 200 && JSON.stringify(r.data).includes("left_early"), detail: msg(r) };
});

// ---------- HR manual entry ----------
const MANUAL_DAY = HALF_DAY; // outsider has no record that day
await check("Manual entry", "HR enters a day for an employee -> Present, approved, source hr", async () => {
  const r = await call("POST", "/attendance/manual-entries", hr, { employee: outsider.id, date: MANUAL_DAY, checkIn: "09:30", checkOut: "18:30", reason: "Biometric device was down" });
  const day = await Attendance.findOne({ employee: outsider.id, date: MANUAL_DAY }).lean();
  return { pass: r.status === 201 && r.data?.source === "hr" && r.data?.status === "Approved" && day?.status === "Present", detail: `${msg(r)} day=${day?.status}` };
});
await check("Manual entry", "a manager can't", async () =>
  expect(await call("POST", "/attendance/manual-entries", mgr.token, { employee: emp2.id, date: MANUAL_DAY, checkIn: "09:30", checkOut: "18:30", reason: "Device was down" }), 403));
await check("Manual entry", "HR can't enter their own", async () =>
  expect(await call("POST", "/attendance/manual-entries", hr, { employee: hrEmployee._id, date: MANUAL_DAY, checkIn: "09:30", checkOut: "18:30", reason: "Device was down" }), 403));
await check("Manual entry", "older than the 90-day window -> 400", async () => {
  const r = await call("POST", "/attendance/manual-entries", hr, { employee: outsider.id, date: addDays(TODAY, -120), checkIn: "09:30", checkOut: "18:30", reason: "Device was down" });
  return expect(r, 400);
});

// ---------- Monthly attendance report ----------
const REPORT_MONTH = MANUAL_DAY.slice(0, 7);
await check("Attendance report", "HR: the month for the company lists its employees", async () => {
  const r = await call("GET", `/attendance/reports/monthly?month=${REPORT_MONTH}&company=${companyId}`, hr);
  const text = JSON.stringify(r.data);
  return { pass: r.status === 200 && text.includes(`OUT${RUN}`) && text.includes(`EMP${RUN}`), detail: `${msg(r)} ${text.length} chars` };
});
await check("Attendance report", "CSV export", async () => {
  const r = await callRaw(`/attendance/reports/monthly?month=${REPORT_MONTH}&company=${companyId}&format=csv`, hr);
  return { pass: r.status === 200 && r.type.includes("text/csv") && r.text.includes(`OUT${RUN}`), detail: `${r.status} ${r.type} ${r.text.split("\n")[0].slice(0, 60)}` };
});
await check("Attendance report", "a manager sees only their team", async () => {
  const r = await call("GET", `/attendance/reports/monthly?month=${REPORT_MONTH}`, mgr.token);
  const text = JSON.stringify(r.data);
  return { pass: r.status === 200 && text.includes(`EMP${RUN}`) && !text.includes(`OUT${RUN}`), detail: msg(r) };
});
await check("Attendance report", "an employee can't", async () => expect(await call("GET", `/attendance/reports/monthly?month=${REPORT_MONTH}`, emp), 403));
await check("Attendance report", "bad month -> 400", async () => expect(await call("GET", "/attendance/reports/monthly?month=2026-13", hr), 400));

// ---------- Leave report ----------
const LR = `from=${D(0)}&to=${D(30)}`;
await check("Leave report", "HR: approved leave in the range (the report's EL day)", async () => {
  const r = await call("GET", `/leave-reports/summary?${LR}`, hr);
  return { pass: r.status === 200 && JSON.stringify(r.data).includes(`EMP${RUN}`), detail: msg(r) };
});
await check("Leave report", "CSV export", async () => {
  const r = await callRaw(`/leave-reports/summary?${LR}&format=csv`, hr);
  return { pass: r.status === 200 && r.type.includes("text/csv") && r.text.includes(`EMP${RUN}`), detail: `${r.status} ${r.type}` };
});
await check("Leave report", "a manager sees only their team", async () => {
  const r = await call("GET", `/leave-reports/summary?${LR}`, mgr.token);
  const text = JSON.stringify(r.data);
  return { pass: r.status === 200 && text.includes(`EMP${RUN}`) && !text.includes(`OUT${RUN}`), detail: msg(r) };
});
await check("Leave report", "an employee can't", async () => expect(await call("GET", `/leave-reports/summary?${LR}`, emp), 403));

// ---------- Optional holidays ----------
// Three working days in one calendar year (the quota is per year).
const OPTIONAL_DAYS = (() => {
  for (let start = D(17); ; start = addDays(start, 1)) {
    const days = [start, addDays(start, 1), addDays(start, 2)];
    if (days.every((day) => !isWeeklyOff(day) && day.slice(0, 4) === start.slice(0, 4))) return days;
  }
})();
const optionalIds = [];
for (const [index, day] of OPTIONAL_DAYS.entries()) {
  const r = await call("POST", "/holidays", hr, { name: `Smoke optional ${index + 1}`, date: day, type: "Optional", company: companyId });
  optionalIds.push(r.data?._id || r.data?.holiday?._id || r.data?.created?._id);
}
const daysOn = async (day) => (await call("GET", `/leaves/preview?leaveType=EL&startDate=${day}&endDate=${day}`, emp2.token)).data?.requestedDays;
await check("Optional holiday", "created for the company (type Optional)", async () => ({ pass: optionalIds.every(Boolean), detail: optionalIds.join(",") }));
await check("Optional holiday", "a working day until the employee opts in", async () => {
  const days = await daysOn(OPTIONAL_DAYS[0]);
  return { pass: days === 1, detail: `days=${days}` };
});
await check("Optional holiday", "the employee opts in: the day is off for them", async () => {
  const r = await call("POST", `/holidays/${optionalIds[0]}/choose`, emp2.token, {});
  const days = await daysOn(OPTIONAL_DAYS[0]);
  return { pass: r.status < 300 && days === 0, detail: `${msg(r)} days=${days}` };
});
await check("Optional holiday", "the quota (2 a year) refuses a third", async () => {
  const second = await call("POST", `/holidays/${optionalIds[1]}/choose`, emp2.token, {});
  const third = await call("POST", `/holidays/${optionalIds[2]}/choose`, emp2.token, {});
  return { pass: second.status < 300 && third.status >= 400 && third.status < 500, detail: `second ${second.status}, third ${msg(third)}` };
});
await check("Optional holiday", "withdrawing makes it a working day again", async () => {
  const r = await call("DELETE", `/holidays/${optionalIds[0]}/choose`, emp2.token);
  const days = await daysOn(OPTIONAL_DAYS[0]);
  return { pass: r.status === 200 && days === 1, detail: `${msg(r)} days=${days}` };
});
await check("Optional holiday", "someone else's choice doesn't affect them", async () => {
  const days = (await call("GET", `/leaves/preview?leaveType=EL&startDate=${OPTIONAL_DAYS[1]}&endDate=${OPTIONAL_DAYS[1]}`, early.token)).data?.requestedDays;
  return { pass: days === 1, detail: `days=${days}` };
});

// ---------- Organization: locked fields, correction, promotion, history ----------
const orgCreate = async (path, body) => {
  const r = await call("POST", path, hr, body);
  return r.data?._id || r.data?.designation?._id || r.data?.jobLevel?._id || r.data?.location?._id || r.data?.data?._id || null;
};
const engineer = await orgCreate("/organization/designations", { company: companyId, name: `Smoke Engineer ${RUN}`, code: `SE${RUN}`.toUpperCase() });
const senior = await orgCreate("/organization/designations", { company: companyId, name: `Smoke Senior Engineer ${RUN}`, code: `SSE${RUN}`.toUpperCase() });
const site = await orgCreate("/organization/locations", { company: companyId, name: `Smoke Site ${RUN}`, code: `SS${RUN}`.toUpperCase(), type: "Branch Office" });
const fmgr = await createEmployee("fmgr", "manager");
await check("Org setup", "designations, a location and a functional manager created", async () => ({ pass: Boolean(engineer && senior && site), detail: `${engineer} ${senior} ${site}` }));

await check("Locked fields", "the employee PUT refuses designation, company and location", async () => {
  const a = await call("PUT", `/employees/${emp2.id}`, hr, { designationId: engineer });
  const b = await call("PUT", `/employees/${emp2.id}`, hr, { company: companyB });
  const c = await call("PUT", `/employees/${emp2.id}`, hr, { locationId: site });
  const d = await call("PUT", `/employees/${emp2.id}`, hr, { employmentStatus: "inactive" });
  return { pass: [a, b, c, d].every((r) => r.status === 400), detail: [a, b, c, d].map(msg).join(" / ").slice(0, 160) };
});
await check("Locked fields", "other fields still save", async () => expect(await call("PUT", `/employees/${emp2.id}`, hr, { phone: "9876501234" }), 200));

await check("Correction", "without a reason -> 400", async () =>
  expect(await call("POST", `/employees/${emp2.id}/corrections`, hr, { to: { designation: engineer }, reason: "oops" }), 400));
await check("Correction", "a manager can't", async () =>
  expect(await call("POST", `/employees/${emp2.id}/corrections`, mgr.token, { to: { designation: engineer }, reason: "Designation was missed at onboarding" }), 403));
await check("Correction", "HR corrects designation, location and functional manager with a reason", async () => {
  const r = await call("POST", `/employees/${emp2.id}/corrections`, hr, {
    to: { designation: engineer, location: site, functionalManager: fmgr.id },
    reason: "Missed at onboarding: designation, site and functional manager",
  });
  const saved = await Employee.findById(emp2.id).select("designationId locationId functionalManager").lean();
  return {
    pass: r.status === 201 && String(saved.designationId) === engineer && String(saved.locationId) === site && String(saved.functionalManager) === fmgr.id,
    detail: msg(r),
  };
});

let promotionId;
await check("Promotion", "a promotion that doesn't change designation or job level -> 400", async () => {
  const current = await Employee.findById(emp2.id).lean();
  const r = await call("POST", "/organization/transfers", hr, {
    employeeId: emp2.id,
    transferType: "Promotion",
    effectiveDate: TODAY,
    reason: "Annual promotion cycle",
    to: { company: companyId, designation: String(current.designationId), location: site, reportingManager: mgr.id, functionalManager: fmgr.id, siteManager: outsider.id },
  });
  return expect(r, 400);
});
await check("Promotion", "draft -> submit -> another HR user approves -> apply: designation changes", async () => {
  const draft = await call("POST", "/organization/transfers", hr, {
    employeeId: emp2.id,
    transferType: "Promotion",
    effectiveDate: TODAY,
    reason: "Annual promotion cycle",
    to: { company: companyId, designation: senior, location: site, reportingManager: mgr.id, functionalManager: fmgr.id },
  });
  promotionId = draft.data?.transfer?._id;
  const submit = await call("PATCH", `/organization/transfers/${promotionId}/submit`, hr, {});
  // Reviewed by another HR user: nobody approves a transfer they requested.
  const review = await call("PATCH", `/organization/transfers/${promotionId}/review`, hr2.token, { decision: "Approved" });
  const apply = await call("PATCH", `/organization/transfers/${promotionId}/apply`, hr, {});
  const saved = await Employee.findById(emp2.id).select("designationId manager functionalManager").lean();
  return {
    pass: draft.status === 201 && apply.status === 200 && String(saved.designationId) === senior && String(saved.manager) === mgr.id && String(saved.functionalManager) === fmgr.id,
    detail: `draft ${msg(draft)}; submit ${submit.status}; review ${review.status}; apply ${msg(apply)}`,
  };
});
const kinds = (r) => (r.data?.events || []).map((event) => event.kind);
await check("History", "the employee sees their own: promotion and correction", async () => {
  const r = await call("GET", `/employees/${emp2.id}/history`, emp2.token);
  return { pass: r.status === 200 && kinds(r).includes("promotion") && kinds(r).includes("correction"), detail: `${msg(r)} ${kinds(r)}` };
});
await check("History", "their manager sees it; HR sees it", async () => {
  const m = await call("GET", `/employees/${emp2.id}/history`, mgr.token);
  const h = await call("GET", `/employees/${emp2.id}/history`, hr);
  return { pass: m.status === 200 && h.status === 200, detail: `${m.status} / ${h.status}` };
});
await check("History", "someone outside the team can't", async () => {
  const a = await call("GET", `/employees/${emp2.id}/history`, outsider.token);
  const b = await call("GET", `/employees/${outsider.id}/history`, mgr.token);
  return { pass: a.status === 403 && b.status === 403, detail: `${a.status} / ${b.status}` };
});

// ---------- Exit clearance (with a held DSC), exit, rejoin ----------
const leaver = await createEmployee("leaver", "employee", mgr.id);
const lifecycle = (body) => call("POST", `/employees/${leaver.id}/lifecycle`, hr, body);
const clearanceOf = async () => (await call("GET", `/employees/${leaver.id}/clearance`, hr)).data?.clearance;
const item = (clearance, key) => (clearance?.items || []).find((entry) => entry.key === key);
const dscId = (await call("GET", `/organization/companies/${companyId}/signatories`, hr)).data?.signatories?.[0]?.dscs?.[0]?._id;
const dscUrl = (action) => `/organization/companies/${companyId}/dscs/${dscId}/${action}`;
await check("Exit clearance", "the leaver holds a DSC (issued and accepted)", async () => {
  const issue = await call("POST", dscUrl("issue"), hr, { employeeId: leaver.id });
  const accept = await call("POST", `/dscs/${dscId}/accept`, leaver.token);
  return { pass: issue.status === 200 && accept.status === 200, detail: `issue ${msg(issue)}; accept ${msg(accept)}` };
});
await check("Exit clearance", "notice starts: a clearance opens with the 5 items and the DSC item pending", async () => {
  const r = await lifecycle({ action: "start_notice", noticeStartDate: addDays(TODAY, -2), lastWorkingDate: YESTERDAY, reason: "Moving to another city" });
  const clearance = await clearanceOf();
  const keys = (clearance?.items || []).map((entry) => entry.key);
  return {
    pass: r.status === 200 && ["it", "finance", "admin", "manager", "hr", "dsc"].every((key) => keys.includes(key)) && item(clearance, "dsc")?.status === "Pending" && item(clearance, "dsc")?.heldDscs?.length === 1,
    detail: `${msg(r)} items=${keys} dsc=${item(clearance, "dsc")?.status}`,
  };
});
await check("Exit clearance", "the exit is refused while items are pending", async () => expect(await lifecycle({ action: "exit" }), 409));
await check("Exit clearance", "the reporting manager clears the handover, not IT", async () => {
  const handover = await call("PATCH", `/employees/${leaver.id}/clearance/items/manager`, mgr.token, { status: "Cleared" });
  const it = await call("PATCH", `/employees/${leaver.id}/clearance/items/it`, mgr.token, { status: "Cleared" });
  return { pass: handover.status === 200 && it.status === 403, detail: `manager ${msg(handover)}; it ${it.status}` };
});
await check("Exit clearance", "the DSC item can't be cleared by hand", async () =>
  expect(await call("PATCH", `/employees/${leaver.id}/clearance/items/dsc`, hr, { status: "Cleared" }), 400));
await check("Exit clearance", "HR clears the rest; still refused while the DSC is held", async () => {
  for (const key of ["it", "finance", "admin"]) await call("PATCH", `/employees/${leaver.id}/clearance/items/${key}`, hr, { status: "Cleared" });
  const na = await call("PATCH", `/employees/${leaver.id}/clearance/items/hr`, hr, { status: "Not applicable", note: "Exit interview declined" });
  const exit = await lifecycle({ action: "exit" });
  const clearance = await clearanceOf();
  return { pass: na.status === 200 && exit.status === 409 && clearance?.pending?.length === 1, detail: `na ${na.status}; exit ${msg(exit)}; pending ${clearance?.pending}` };
});
await check("Exit clearance", "the DSC is returned and accepted: the clearance is complete", async () => {
  const back = await call("POST", `/dscs/${dscId}/return`, leaver.token);
  const accepted = await call("POST", dscUrl("accept-return"), hr);
  const clearance = await clearanceOf();
  return { pass: back.status === 200 && accepted.status === 200 && clearance?.complete === true, detail: `return ${back.status}; accept ${accepted.status}; complete ${clearance?.complete}` };
});
await check("Exit", "recorded; the login is turned off", async () => {
  const r = await lifecycle({ action: "exit" });
  const signIn = await call("POST", "/auth/login", null, { email: `leaver.${RUN}@demo.com`, password: NEW_PASSWORD });
  return { pass: r.status === 200 && signIn.status !== 200, detail: `${msg(r)}; login ${signIn.status}` };
});
await check("Rejoin", "rejoins today as confirmed: login back, both joining dates kept", async () => {
  const r = await lifecycle({ action: "rejoin", rejoinDate: TODAY, stage: "confirmed", reason: "Rehired after the move fell through" });
  const saved = await Employee.findById(leaver.id).select("joiningDate originalJoiningDate employmentStatus employment.previousStints").lean();
  const signIn = await call("POST", "/auth/login", null, { email: `leaver.${RUN}@demo.com`, password: NEW_PASSWORD });
  return {
    pass:
      r.status === 200 &&
      todayStr(saved.joiningDate) === TODAY &&
      todayStr(saved.originalJoiningDate) === "2025-01-15" &&
      saved.employmentStatus === "active" &&
      saved.employment.previousStints.length === 1 &&
      signIn.status === 200,
    detail: `${msg(r)} joining=${saved?.joiningDate?.toISOString?.().slice(0, 10)} original=${saved?.originalJoiningDate?.toISOString?.().slice(0, 10)} login=${signIn.status}`,
  };
});
await check("Rejoin", "EL credits count from the rejoining date", async () => {
  await runMonthlyCreditJob({});
  const token = await login(`leaver.${RUN}@demo.com`, false, NEW_PASSWORD);
  const r = await call("GET", "/leave-balances/me", token);
  const expected = Number(TODAY.slice(8, 10)) <= 15 ? 1 : 0; // joiners after the 15th start next month
  return { pass: balanceOf(r.data, "EL") === expected, detail: `EL=${balanceOf(r.data, "EL")} expected ${expected} (not ${EXPECTED_EL})` };
});
await check("Rejoin", "the history shows notice, exit and rejoin", async () => {
  const r = await call("GET", `/employees/${leaver.id}/history`, hr);
  const types = (r.data?.events || []).map((event) => event.type);
  return { pass: ["start_notice", "exit", "rejoin"].every((type) => types.includes(type)), detail: `${types}` };
});

// ---------- Approval chain: functional manager, then HR ----------
try {
  await check("Approval chain", "HR saves 2 levels: functional manager, then HR", async () =>
    expect(await call("PUT", "/leave-policy/approval-chain", hr, { chain: [{ kind: "functional_manager" }, { kind: "hr" }] }), 200, (d) => d.chain?.length === 2));
  await check("Approval chain", "a manager can't change it", async () => expect(await call("PUT", "/leave-policy/approval-chain", mgr.token, { chain: [] }), 403));
  let chained;
  await check("Approval chain", "a new request gets both levels, waiting for the functional manager", async () => {
    const r = await call("POST", "/leaves", emp2.token, { leaveType: "EL", startDate: D(8), endDate: D(8), reason: "Chain test" });
    chained = leaveId(r);
    const stages = r.data?.leave?.approvalStages || r.data?.approvalStages || [];
    return { pass: r.status === 201 && stages.length === 2 && stages[0].status === "Pending", detail: `${msg(r)} stages=${stages.map((s) => s.kind)}` };
  });
  await check("Approval chain", "the reporting manager isn't a level: refused", async () => expect(await call("PATCH", `/leaves/${chained}/approve`, mgr.token, {}), 403));
  await check("Approval chain", "the functional manager sees it waiting for them", async () => {
    const r = await call("GET", "/leaves?awaiting=me", fmgr.token);
    const all = await call("GET", "/leaves", fmgr.token);
    const has = (res) => (Array.isArray(res.data) ? res.data : []).some((l) => l._id === chained);
    return { pass: has(r) && has(all), detail: `${r.status} / ${all.status}` };
  });
  await check("Approval chain", "the functional manager approves level 1: still pending, now waiting for HR", async () => {
    const r = await call("PATCH", `/leaves/${chained}/approve`, fmgr.token, { reviewNote: "Fine by me" });
    const leave = r.data?.leave;
    return { pass: r.status === 200 && leave?.status === "Pending" && leave.approvalStages?.[0]?.status === "Approved", detail: `${msg(r)} ${leave?.status}` };
  });
  await check("Approval chain", "notified: the applicant (level approved) and the HR inbox (to review)", async () => {
    const mine = await call("GET", "/notifications", emp2.token);
    const inbox = await call("GET", "/notifications", hr);
    const forLeave = (list, type) => (list.data?.notifications || []).some((n) => n.type === type && String(n.leaveRequest?._id || n.leaveRequest) === String(chained));
    return { pass: forLeave(mine, "LEAVE_STAGE_APPROVED") && forLeave(inbox, "LEAVE_SUBMITTED"), detail: `${mine.status} / ${inbox.status}` };
  });
  await check("Approval chain", "the functional manager can't decide the HR level", async () => expect(await call("PATCH", `/leaves/${chained}/approve`, fmgr.token, {}), 403));
  await check("Approval chain", "HR approves level 2: approved, EL debited", async () => {
    const before = balanceOf((await call("GET", "/leave-balances/me", emp2.token)).data, "EL");
    const r = await call("PATCH", `/leaves/${chained}/approve`, hr, {});
    const after = balanceOf((await call("GET", "/leave-balances/me", emp2.token)).data, "EL");
    return { pass: r.status === 200 && r.data?.leave?.status === "Approved" && after === before - 1, detail: `${msg(r)} EL ${before} -> ${after}` };
  });
  await call("PATCH", `/leaves/${chained}/cancel`, emp2.token, {});
} finally {
  // Back to the default for everyone else on hrms_dev.
  await call("PUT", "/leave-policy/approval-chain", hr, { chain: [] });
}
await check("Approval chain", "cleared again: a new request has no levels (the one-step review)", async () => {
  const r = await call("POST", "/leaves", emp2.token, { leaveType: "EL", startDate: D(9), endDate: D(9), reason: "No chain" });
  const stages = r.data?.leave?.approvalStages || r.data?.approvalStages || [];
  await call("PATCH", `/leaves/${leaveId(r)}/cancel`, emp2.token, {});
  return { pass: r.status === 201 && stages.length === 0, detail: `${msg(r)} stages=${stages.length}` };
});

// ====================================================================
// Day 5: tasks, help requests, DARs, performance, dashboards
// ====================================================================

// multipart upload of a small in-memory file
const upload = async (path, token, name, type, content) => {
  const form = new FormData();
  form.append("file", new Blob([content], { type }), name);
  const res = await fetch(API + path, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form });
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* empty body */
  }
  return { status: res.status, data };
};
const notified = async (token, type, field, id) =>
  ((await call("GET", "/notifications", token)).data?.notifications || []).some((n) => n.type === type && String(n[field]?._id || n[field]) === String(id));
const taskIn = (r, id) => (r.data?.assignments || []).some((t) => t._id === id);
const helperEmp = await createEmployee("helper", "employee", mgr.id);

// ---------- Celebrations and awards ----------
// Earlier runs' awards to smoke employees would block this week's award
// (one per type and period): withdrawn here, whatever happened before.
await check("Reset", "earlier smoke runs' awards are withdrawn", async () => {
  const smokeIds = (await Employee.find({ "personal.firstName": "Smoke" }).select("_id").lean()).map((e) => e._id);
  await Award.updateMany({ status: "active", employee: { $in: smokeIds } }, { $set: { status: "withdrawn", withdrawnAt: new Date(), withdrawReason: "smoke reset" } });
  return { pass: !(await Award.exists({ status: "active", employee: { $in: smokeIds } })) };
});
const inTwoDays = plusDays(TODAY, 2);
const celebrationsAs = async (token) => (await call("GET", "/celebrations", token)).data;
const birthdayOf = (data, id) => (data?.items || []).find((i) => i.kind === "birthday" && i.employee._id === String(id));
let celeb;
await check("Celebrations", "a birthday in two days shows to colleagues as day and month only", async () => {
  // Born 1990 on the day two days from now; joined three years ago today + 3.
  const set = await call("PUT", `/employees/${emp2.id}`, hr, { personal: { dateOfBirth: `1990-${inTwoDays.slice(5)}` } });
  if (set.status !== 200) return { pass: false, detail: msg(set) };
  const data = await celebrationsAs(outsider.token);
  const item = birthdayOf(data, emp2.id);
  const json = JSON.stringify(data);
  return { pass: Boolean(item) && item.date === inTwoDays && !json.includes("1990") && !/dateOfBirth|"age"/.test(json), detail: item ? item.date : "not listed" };
});
await check("Celebrations", "a work anniversary shows the years completed", async () => {
  const joined = `${Number(TODAY.slice(0, 4)) - 3}${plusDays(TODAY, 3).slice(4)}`;
  const r = await call("POST", "/employees", hr, {
    email: `celeb.${RUN}@demo.com`, role: "employee", employeeId: `CELEB${RUN}`, department: "Engineering",
    joiningDate: joined, personal: { firstName: "Smoke", lastName: "celeb" }, company: companyId,
  });
  if (r.status !== 201) return { pass: false, detail: msg(r) };
  celeb = r.data.employee._id;
  const item = ((await celebrationsAs(emp2.token))?.items || []).find((i) => i.kind === "anniversary" && i.employee._id === String(celeb));
  return { pass: item?.years === 3, detail: item ? `${item.date} ${item.years}` : `not listed (joined ${joined})` };
});
await check("Celebrations", "a hidden birthday is left out for others, shown (marked) to its owner", async () => {
  const off = await call("PUT", "/celebrations/me", emp2.token, { hideBirthday: true });
  const others = birthdayOf(await celebrationsAs(outsider.token), emp2.id);
  const own = await celebrationsAs(emp2.token);
  const mine = birthdayOf(own, emp2.id);
  return { pass: off.status === 200 && !others && mine?.hidden === true && own.me?.hideBirthday === true, detail: msg(off) };
});
await check("Celebrations", "HR editing the employee doesn't change their choice", async () => {
  await call("PUT", `/employees/${emp2.id}`, hr, { personal: { hideBirthday: false, middleName: "" } });
  return { pass: !birthdayOf(await celebrationsAs(outsider.token), emp2.id) };
});
await check("Celebrations", "input checks: a bad switch value and a bad or too long range get 400", async () => {
  const a = await call("PUT", "/celebrations/me", emp2.token, { hideBirthday: "yes" });
  const b = await call("GET", "/celebrations?from=2026-02-30", emp2.token);
  const c = await call("GET", `/celebrations?from=${TODAY}&to=${plusDays(TODAY, 90)}`, emp2.token);
  return { pass: a.status === 400 && b.status === 400 && c.status === 400, detail: `${a.status} ${b.status} ${c.status}` };
});
await check("Celebrations", "shown again when the owner turns it back on", async () => {
  const on = await call("PUT", "/celebrations/me", emp2.token, { hideBirthday: false });
  return { pass: on.status === 200 && Boolean(birthdayOf(await celebrationsAs(outsider.token), emp2.id)) };
});

// Photos: a 1x1 PNG fixture in the private uploads folder for emp2 (birthday
// in two days) and mgr (nothing to celebrate); removed at the end.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAwS2OUAAAAABJRU5ErkJggg==", "base64");
const photoFile = `smoke-photo-${RUN}.png`;
// Into the same file store the API uses (FILE_STORAGE; GridFS for smoke:local).
await getFileStore().save(EMPLOYEE_AREA, photoFile, Readable.from([PNG]), { contentType: "image/png" });
await Employee.updateMany({ _id: { $in: [emp2.id, mgr.id] } }, { $set: { profilePicture: { filename: photoFile, originalName: "me.png", mimeType: "image/png" } } });
const photoAs = async (token, id) => {
  const res = await fetch(`${API}/celebrations/photo/${id}`, { headers: { Authorization: `Bearer ${token}` } });
  const body = Buffer.from(await res.arrayBuffer());
  return { status: res.status, type: res.headers.get("content-type") || "", body, headers: JSON.stringify([...res.headers]) };
};
await check("Celebrations", "a colleague sees the photo of someone celebrating soon; the list says only hasPhoto", async () => {
  const p = await photoAs(outsider.token, emp2.id);
  const data = await celebrationsAs(outsider.token);
  const json = JSON.stringify(data);
  return {
    pass: p.status === 200 && p.type.startsWith("image/png") && p.body.equals(PNG) && !p.headers.includes(photoFile) && birthdayOf(data, emp2.id)?.employee.hasPhoto === true && !json.includes(photoFile) && !/filename|private_uploads/.test(json),
    detail: `${p.status} ${p.type}`,
  };
});
await check("Celebrations", "no photo of someone not shown (404, same as none); a hidden birthday hides the photo from others, not from its owner", async () => {
  const notShown = await photoAs(outsider.token, mgr.id);
  await call("PUT", "/celebrations/me", emp2.token, { hideBirthday: true });
  const hidden = await photoAs(outsider.token, emp2.id);
  const own = await photoAs(emp2.token, emp2.id);
  await call("PUT", "/celebrations/me", emp2.token, { hideBirthday: false });
  const bad = await photoAs(outsider.token, "not-an-id");
  return { pass: notShown.status === 404 && hidden.status === 404 && own.status === 200 && bad.status === 400, detail: `${notShown.status} ${hidden.status} ${own.status} ${bad.status}` };
});

// Wishes: the outsider has a birthday today.
await Employee.updateOne({ _id: outsider.id }, { $set: { "personal.dateOfBirth": new Date(`1991-${TODAY.slice(5)}T00:00:00Z`) } });
await check("Celebrations", "Send wishes: a bell notification naming the sender; once a day; marked as sent", async () => {
  const first = await call("POST", "/celebrations/wishes", emp2.token, { employeeId: outsider.id, kind: "birthday" });
  const again = await call("POST", "/celebrations/wishes", emp2.token, { employeeId: outsider.id, kind: "birthday" });
  const inbox = (await call("GET", "/notifications", outsider.token)).data?.notifications || [];
  const wish = inbox.find((n) => n.type === "CELEBRATION_WISH");
  const sender = (await User.findOne({ email: `emp.${RUN}@demo.com` }).select("name").lean())?.name;
  const mine = (await celebrationsAs(emp2.token)).items.find((i) => i.kind === "birthday" && i.employee._id === String(outsider.id) && i.date === TODAY);
  return {
    pass: first.status === 201 && again.status === 409 && Boolean(wish) && Boolean(sender) && wish.title.includes(sender) && mine?.wished === true,
    detail: `${first.status} ${again.status} ${wish?.title || "no notification"}`,
  };
});
await check("Celebrations", "wishes: not to yourself, not without a celebration today, no free text, input checks", async () => {
  const self = await call("POST", "/celebrations/wishes", outsider.token, { employeeId: outsider.id, kind: "birthday" });
  const notToday = await call("POST", "/celebrations/wishes", outsider.token, { employeeId: emp2.id, kind: "birthday" });
  const wrongKind = await call("POST", "/celebrations/wishes", hr, { employeeId: outsider.id, kind: "anniversary" });
  const badKind = await call("POST", "/celebrations/wishes", hr, { employeeId: outsider.id, kind: "party" });
  const fromHr = await call("POST", "/celebrations/wishes", hr, { employeeId: outsider.id, kind: "birthday", message: "free text is ignored" });
  const stored = await mongoose.connection.collection("celebrationwishes").findOne({ to: new mongoose.Types.ObjectId(outsider.id), kind: "birthday" }, { sort: { _id: -1 } });
  return {
    pass: self.status === 400 && notToday.status === 409 && wrongKind.status === 409 && badKind.status === 400 && fromHr.status === 201 && stored && !("message" in stored),
    detail: `${self.status} ${notToday.status} ${wrongKind.status} ${badKind.status} ${fromHr.status}`,
  };
});
await check("Celebrations", "past awards are open to everyone signed in; limit checked", async () => {
  const a = await call("GET", "/awards/past", outsider.token);
  const b = await call("GET", "/awards/past?limit=0", outsider.token);
  const c = await call("GET", "/awards/past");
  return { pass: a.status === 200 && Array.isArray(a.data.awards) && typeof a.data.total === "number" && b.status === 400 && c.status === 401, detail: `${a.status} ${b.status} ${c.status}` };
});

let award;
await check("Awards", "an employee can't give an award (403)", async () =>
  expect(await call("POST", "/awards", emp2.token, { employee: emp2.id, type: "week", date: TODAY, reason: "Self nomination" }), 403));
await check("Awards", "HR gives Employee of the Week; the winner is notified", async () => {
  const r = await call("POST", "/awards", hr, { employee: emp2.id, type: "week", date: TODAY, reason: `Closed the release checklist ${RUN}` });
  award = r.data?._id;
  const told = award && (await notified(emp2.token, "AWARD_GIVEN", "employee", emp2.id));
  return { pass: r.status === 201 && r.data.periodStart <= TODAY && TODAY <= r.data.periodEnd && Boolean(told), detail: `${msg(r)} ${r.data?.periodLabel || ""}` };
});
await check("Awards", "one award per type per period: a second one gets 409", async () =>
  expect(await call("POST", "/awards", hr, { employee: outsider.id, type: "week", date: TODAY, reason: "Also great work" }), 409));
await check("Awards", "input checks: type, reason length, employee id", async () => {
  const a = await call("POST", "/awards", hr, { employee: emp2.id, type: "day", date: TODAY, reason: "Great work" });
  const b = await call("POST", "/awards", hr, { employee: emp2.id, type: "month", date: TODAY, reason: "x".repeat(301) });
  const c = await call("POST", "/awards", hr, { employee: "not-an-id", type: "month", date: TODAY, reason: "Great work" });
  return { pass: [a, b, c].every((r) => r.status === 400), detail: [a, b, c].map((r) => r.status).join(" ") };
});
await check("Awards", "everyone sees the current award and the winner's Profile list", async () => {
  const current = (await call("GET", "/awards/current", outsider.token)).data?.awards || [];
  const profile = (await call("GET", `/awards/employee/${emp2.id}`, outsider.token)).data?.awards || [];
  return { pass: current.some((a) => a._id === award) && profile.some((a) => a._id === award) };
});
await check("Awards", "HR changes the reason; the history has both entries", async () => {
  const r = await call("PUT", `/awards/${award}`, hr, { reason: `Closed the release checklist early ${RUN}` });
  const history = (await call("GET", `/awards/${award}/history`, hr)).data?.history || [];
  return { pass: r.status === 200 && history.map((h) => h.action).join(",") === "given,updated", detail: msg(r) };
});
await check("Awards", "HR withdraws it: gone from the dashboard and Profile; it can't be changed", async () => {
  const w = await call("POST", `/awards/${award}/withdraw`, hr, { reason: "smoke check" });
  const current = (await call("GET", "/awards/current", outsider.token)).data?.awards || [];
  const profile = (await call("GET", `/awards/employee/${emp2.id}`, outsider.token)).data?.awards || [];
  const edit = await call("PUT", `/awards/${award}`, hr, { reason: "Too late now" });
  const history = (await call("GET", `/awards/${award}/history`, hr)).data?.history || [];
  return { pass: w.status === 200 && !current.some((a) => a._id === award) && !profile.some((a) => a._id === award) && edit.status === 409 && history.at(-1)?.action === "withdrawn", detail: `${msg(w)} edit=${edit.status}` };
});
await check("Awards", "the Awards page list and the winner list need award.manage", async () => {
  const a = await call("GET", "/awards", emp2.token);
  const b = await call("GET", "/awards/employees", emp2.token);
  const c = await call("GET", "/awards", hr);
  return { pass: a.status === 403 && b.status === 403 && c.status === 200 && (c.data.awards || []).some((x) => x._id === award && x.status === "withdrawn"), detail: `${a.status} ${b.status} ${c.status}` };
});

// The photo fixture goes; the records pointing at it go with the run.
await getFileStore().remove(EMPLOYEE_AREA, photoFile);
await Employee.updateMany({ _id: { $in: [emp2.id, mgr.id] } }, { $set: { profilePicture: { filename: "", originalName: "", mimeType: "" } } });

// ---------- Tasks ----------
let selfTask;
let teamTask;
let hrTask;
await check("Tasks", "an employee self-assigns (start today), recorded as created", async () => {
  const r = await call("POST", "/task-assignments", emp2.token, { title: `Self ${RUN}`, dueDate: D(5) });
  selfTask = r.data?.assignment?._id;
  const detail = await call("GET", `/task-assignments/${selfTask}`, emp2.token);
  const t = detail.data?.assignment;
  return { pass: r.status === 201 && t?.assignedByKind === "self" && t?.startDate === TODAY && t?.activityHistory?.[0]?.action === "created", detail: msg(r) };
});
await check("Tasks", "an employee can't assign to someone else", async () =>
  expect(await call("POST", "/task-assignments", emp2.token, { title: "No", dueDate: D(5), assignedTo: outsider.id }), 403));
await check("Tasks", "a manager assigns to a report (assigned by manager); the report is notified", async () => {
  const r = await call("POST", "/task-assignments", mgr.token, { title: `Team ${RUN}`, dueDate: D(6), startDate: TODAY, priority: "High", assignedTo: emp2.id });
  teamTask = r.data?.assignment?._id;
  const t = (await call("GET", `/task-assignments/${teamTask}`, mgr.token)).data?.assignment;
  return { pass: r.status === 201 && t?.assignedByKind === "manager" && (await notified(emp2.token, "TASK_ASSIGNED", "taskAssignment", teamTask)), detail: msg(r) };
});
await check("Tasks", "a manager can't assign outside the team", async () =>
  expect(await call("POST", "/task-assignments", mgr.token, { title: "No", dueDate: D(6), assignedTo: outsider.id }), 403));
await check("Tasks", "HR assigns to anyone (assigned by HR), here already overdue", async () => {
  const r = await call("POST", "/task-assignments", hr, { title: `HR ${RUN}`, startDate: addDays(TODAY, -3), dueDate: YESTERDAY, assignedTo: outsider.id });
  hrTask = r.data?.assignment?._id;
  return expect(r, 201, (d) => d.assignment?.assignedByKind === "hr");
});
await check("Tasks", "the start date can't be after the due date", async () =>
  expect(await call("POST", "/task-assignments", emp2.token, { title: "Bad", startDate: D(6), dueDate: D(5) }), 400));
await check("Tasks", "visibility: the outsider can't open a team task; the manager and the report can", async () => {
  const out = await call("GET", `/task-assignments/${teamTask}`, outsider.token);
  const m = await call("GET", "/task-assignments", mgr.token);
  const mine = await call("GET", "/task-assignments?view=mine", emp2.token);
  return { pass: out.status === 404 && taskIn(m, teamTask) && taskIn(mine, teamTask) && taskIn(mine, selfTask), detail: `${out.status} ${m.status} ${mine.status}` };
});
await check("Tasks", "filters: priority, employee and overdue on the server", async () => {
  const pri = await call("GET", `/task-assignments?priority=High&employee=${emp2.id}`, hr);
  const overdue = await call("GET", "/task-assignments?overdue=true", hr);
  const notOverdue = await call("GET", "/task-assignments?overdue=true", emp2.token);
  return {
    pass: taskIn(pri, teamTask) && !taskIn(pri, selfTask) && taskIn(overdue, hrTask) && !taskIn(overdue, teamTask) && !taskIn(notOverdue, teamTask),
    detail: `${pri.status} ${overdue.status} total=${overdue.data?.total}`,
  };
});
await check("Tasks", "status Pending -> In Progress: history from/to, the assigner notified", async () => {
  const r = await call("PATCH", `/task-assignments/${teamTask}/progress`, emp2.token, { status: "In Progress", progress: 20 });
  const t = (await call("GET", `/task-assignments/${teamTask}`, emp2.token)).data?.assignment;
  const change = (t?.activityHistory || []).find((h) => h.action === "status_changed");
  return { pass: r.status === 200 && change?.fromStatus === "Pending" && change?.toStatus === "In Progress" && (await notified(mgr.token, "TASK_STATUS_CHANGED", "taskAssignment", teamTask)), detail: msg(r) };
});
await check("Tasks", "a status can't go back to Pending", async () => expect(await call("PATCH", `/task-assignments/${teamTask}/progress`, emp2.token, { status: "Pending" }), 400));
await check("Tasks", "the manager comments; the report is notified", async () => {
  const r = await call("POST", `/task-assignments/${teamTask}/comments`, mgr.token, { text: "Add last quarter's figures" });
  return { pass: r.status === 201 && (await notified(emp2.token, "TASK_COMMENTED", "taskAssignment", teamTask)), detail: msg(r) };
});
let fileId;
await check("Tasks", "the report attaches a PDF; the manager downloads it, the outsider can't", async () => {
  const r = await upload(`/task-assignments/${teamTask}/attachments`, emp2.token, "plan.pdf", "application/pdf", "%PDF-1.4 smoke");
  fileId = r.data?.attachment?._id;
  const dl = await callRaw(`/task-assignments/${teamTask}/attachments/${fileId}`, mgr.token);
  const out = await callRaw(`/task-assignments/${teamTask}/attachments/${fileId}`, outsider.token);
  return { pass: r.status === 201 && !("storedName" in (r.data?.attachment || {})) && dl.status === 200 && out.status === 404, detail: `${msg(r)} dl=${dl.status} out=${out.status}` };
});
await check("Tasks", "a file type that isn't allowed is refused", async () =>
  expect(await upload(`/task-assignments/${teamTask}/attachments`, emp2.token, "run.exe", "application/x-msdownload", "MZ"), 400));
await check("Tasks", "only the uploader removes a file", async () => {
  const other = await call("DELETE", `/task-assignments/${teamTask}/attachments/${fileId}`, mgr.token);
  const own = await call("DELETE", `/task-assignments/${teamTask}/attachments/${fileId}`, emp2.token);
  return { pass: other.status === 403 && own.status === 200, detail: `${other.status} / ${own.status}` };
});
// File storage (shared/storage/fileStore.js): the usage numbers, and a
// file several chunks long comes back byte for byte, streamed.
const storageUsageNow = async (token) => call("GET", "/storage/usage", token);
await check("File storage", "HR sees the space used against the budget; an employee can't", async () => {
  const mine = await storageUsageNow(hr);
  const emp = await storageUsageNow(emp2.token);
  const d = mine.data || {};
  const ok = mine.status === 200 && d.budgetBytes > 0 && Number.isFinite(d.usedBytes) && ["ok", "warn", "full"].includes(d.level) && / of .* used$/.test(d.text || "") && d.warnPercent === 70;
  return { pass: ok && emp.status === 403, detail: `${mine.status} ${d.driver} ${d.text} / emp ${emp.status}` };
});
await check("File storage", "a 700 KB file is stored, counted, sent back byte for byte and removed", async () => {
  const before = (await storageUsageNow(hr)).data;
  const bytes = new Uint8Array(700 * 1024);
  for (let i = 0; i < bytes.length; i += 1) bytes[i] = (i * 31 + 7) % 251;
  bytes.set(new TextEncoder().encode("%PDF-1.4"), 0);
  const up = await upload(`/task-assignments/${teamTask}/attachments`, emp2.token, "big.pdf", "application/pdf", bytes);
  const id = up.data?.attachment?._id;
  const during = (await storageUsageNow(hr)).data;
  const res = await fetch(API + `/task-assignments/${teamTask}/attachments/${id}`, { headers: { Authorization: `Bearer ${mgr.token}` } });
  const back = new Uint8Array(await res.arrayBuffer());
  const same = back.length === bytes.length && back.every((b, i) => b === bytes[i]);
  const headers = res.headers.get("content-length") === String(bytes.length) && res.headers.get("cache-control") === "private, no-store";
  const del = await call("DELETE", `/task-assignments/${teamTask}/attachments/${id}`, emp2.token);
  const after = (await storageUsageNow(hr)).data;
  const counted = during.usedBytes - before.usedBytes === bytes.length && during.files === before.files + 1;
  const released = after.usedBytes === before.usedBytes && after.files === before.files;
  return {
    pass: up.status === 201 && res.status === 200 && same && headers && counted && del.status === 200 && released,
    detail: `up=${up.status} dl=${res.status} same=${same} headers=${headers} counted=${counted} released=${released}`,
  };
});

await check("Tasks", "the manager adds a team member as helper (notified); someone outside the team is refused", async () => {
  const out = await call("POST", `/task-assignments/${teamTask}/helpers`, mgr.token, { employeeId: outsider.id });
  const r = await call("POST", `/task-assignments/${teamTask}/helpers`, mgr.token, { employeeId: helperEmp.id });
  return { pass: out.status === 403 && r.status === 201 && (await notified(helperEmp.token, "TASK_HELPER_ADDED", "taskAssignment", teamTask)), detail: `${out.status} / ${msg(r)}` };
});
await check("Tasks", "the helper sees it under Helping on and updates progress", async () => {
  const list = await call("GET", "/task-assignments?view=helping", helperEmp.token);
  const r = await call("PATCH", `/task-assignments/${teamTask}/progress`, helperEmp.token, { progress: 50 });
  return { pass: taskIn(list, teamTask) && r.status === 200, detail: `${list.status} / ${msg(r)}` };
});
await check("Tasks", "only the assigner edits: the report is refused, the manager changes the due date", async () => {
  const no = await call("PATCH", `/task-assignments/${teamTask}`, emp2.token, { title: "Mine now" });
  const r = await call("PATCH", `/task-assignments/${teamTask}`, mgr.token, { dueDate: D(7), assignerRemarks: "One more day" });
  return { pass: no.status === 403 && r.status === 200, detail: `${no.status} / ${msg(r)}` };
});
await check("Tasks", "completed is locked: no progress, no edit, no file", async () => {
  const done = await call("PATCH", `/task-assignments/${teamTask}/progress`, emp2.token, { status: "Completed" });
  const progress = await call("PATCH", `/task-assignments/${teamTask}/progress`, emp2.token, { progress: 10 });
  const edit = await call("PATCH", `/task-assignments/${teamTask}`, mgr.token, { title: "Changed" });
  const file = await upload(`/task-assignments/${teamTask}/attachments`, emp2.token, "late.pdf", "application/pdf", "%PDF-1.4");
  return { pass: done.status === 200 && progress.status === 400 && edit.status === 400 && file.status === 400, detail: `${done.status} ${progress.status} ${edit.status} ${file.status}` };
});
await check("Tasks", "reopen needs the assigner and a reason; the report is notified", async () => {
  const byReport = await call("PATCH", `/task-assignments/${teamTask}/reopen`, emp2.token, { reason: "Not done" });
  const noReason = await call("PATCH", `/task-assignments/${teamTask}/reopen`, mgr.token, {});
  const r = await call("PATCH", `/task-assignments/${teamTask}/reopen`, mgr.token, { reason: "Figures missing" });
  return {
    pass: byReport.status === 403 && noReason.status === 400 && r.status === 200 && r.data?.assignment?.status === "In Progress" && (await notified(emp2.token, "TASK_REOPENED", "taskAssignment", teamTask)),
    detail: `${byReport.status} ${noReason.status} ${msg(r)}`,
  };
});
await check("Tasks", "deactivating: not by the employee; the manager can", async () => {
  const no = await call("PATCH", `/task-assignments/${selfTask}/deactivate`, emp2.token);
  const r = await call("PATCH", `/task-assignments/${selfTask}/deactivate`, mgr.token);
  return { pass: no.status === 403 && r.status === 200, detail: `${no.status} / ${msg(r)}` };
});
await check("Tasks", "task templates: HR manages, an employee can only list", async () => {
  const no = await call("POST", "/tasks", emp2.token, { title: "Template" });
  const list = await call("GET", "/tasks", emp2.token);
  return { pass: no.status === 403 && list.status === 200, detail: `${no.status} / ${list.status}` };
});

// ---------- Help requests ----------
// emp2 and helperEmp report to mgr (same team); far reports to mgr2
// (another team); outsider has no manager (HR reviews).
const mgr2 = await createEmployee("mgrtwo", "manager");
const far = await createEmployee("far", "employee", mgr2.id);
const ownTask = async (title) => (await call("POST", "/task-assignments", emp2.token, { title: `${title} ${RUN}`, dueDate: D(5) })).data?.assignment?._id;
const helpTasks = { team: await ownTask("Help team"), cross: await ownTask("Help cross"), hr: await ownTask("Help HR"), cancel: await ownTask("Help cancel") };
const ask = (taskId, helperId, reason = "Need a hand with the numbers") => call("POST", "/help-requests", emp2.token, { taskId, helperId, reason });
const helpReq = async (token, reqId) => ((await call("GET", "/help-requests", token)).data?.requests || []).find((r) => r._id === reqId);

await check("Help", "the picker lists the team first and marks who needs a review", async () => {
  const r = await call("GET", "/help-requests/team-members", emp2.token);
  const list = r.data?.members || [];
  const mate = list.find((m) => m._id === helperEmp.id);
  const other = list.find((m) => m._id === far.id);
  return { pass: r.status === 200 && mate?.sameTeam === true && mate?.needsReview === false && other?.needsReview === true && list[0]?.sameTeam === true, detail: `${r.status} n=${list.length}` };
});
await check("Help", "only the task's assignee can ask; not for oneself", async () => {
  const notMine = await call("POST", "/help-requests", helperEmp.token, { taskId: helpTasks.team, helperId: far.id, reason: "Not my task at all" });
  const self = await ask(helpTasks.team, emp2.id);
  return { pass: notMine.status === 404 && self.status === 400, detail: `${notMine.status} / ${self.status}` };
});

let teamHelp;
await check("Help", "same team: no review; the helper is notified", async () => {
  const r = await ask(helpTasks.team, helperEmp.id);
  teamHelp = r.data?.request?._id;
  return {
    pass: r.status === 201 && r.data?.request?.reviewRequired === false && (await notified(helperEmp.token, "HELP_REQUESTED", "helpRequest", teamHelp)),
    detail: msg(r),
  };
});
await check("Help", "the same open request twice is refused", async () => expect(await ask(helpTasks.team, helperEmp.id), 409));
await check("Help", "the helper accepts: approved at once, now a helper on the task, the requester notified", async () => {
  const r = await call("PATCH", `/help-requests/${teamHelp}/helper-response`, helperEmp.token, { decision: "accepted" });
  const task = await call("GET", `/task-assignments/${helpTasks.team}`, helperEmp.token);
  return {
    pass: r.status === 200 && r.data?.request?.status === "Approved" && task.status === 200 && (await notified(emp2.token, "HELP_ACCEPTED", "helpRequest", teamHelp)),
    detail: `${msg(r)} task=${task.status}`,
  };
});
await check("Help", "progress: only the helper; the requester is notified; 100% completes", async () => {
  const byRequester = await call("PATCH", `/help-requests/${teamHelp}/progress`, emp2.token, { progress: 50 });
  const first = await call("PATCH", `/help-requests/${teamHelp}/progress`, helperEmp.token, { progress: 40, hours: 1.5, note: "Checked Q1" });
  const done = await call("PATCH", `/help-requests/${teamHelp}/progress`, helperEmp.token, { progress: 100, hours: 1 });
  const req = done.data?.request;
  return {
    pass:
      byRequester.status === 403 &&
      first.data?.request?.status === "In Progress" &&
      req?.status === "Completed" &&
      req?.contributions?.length === 2 &&
      (await notified(emp2.token, "HELP_COMPLETED", "helpRequest", teamHelp)),
    detail: `${byRequester.status} ${first.status} ${msg(done)}`,
  };
});
await check("Help", "every step is in the history with from/to", async () => {
  const req = await helpReq(emp2.token, teamHelp);
  const steps = (req?.history || []).map((h) => `${h.action}:${h.toStatus}`).join(",");
  return { pass: steps === "created:Pending Helper,accepted:Approved,started:In Progress,completed:Completed", detail: steps };
});
await check("Help", "contributions: the manager sees their report's, the outsider can't", async () => {
  const r = await call("GET", `/help-requests/contributions?employee=${helperEmp.id}`, mgr.token);
  const out = await call("GET", `/help-requests/contributions?employee=${helperEmp.id}`, outsider.token);
  return { pass: r.status === 200 && r.data?.completed >= 1 && r.data?.hours >= 2.5 && out.status === 403, detail: `${msg(r)} hours=${r.data?.hours} out=${out.status}` };
});

let crossHelp;
await check("Help", "another team: the helper's manager will review", async () => {
  const r = await ask(helpTasks.cross, far.id);
  crossHelp = r.data?.request?._id;
  const reviewer = r.data?.request?.manager?.email;
  return { pass: r.status === 201 && r.data?.request?.reviewRequired === true && reviewer === `mgrtwo.${RUN}@demo.com`, detail: `${msg(r)} reviewer=${reviewer}` };
});
await check("Help", "after the helper accepts it waits for review; the reviewer is notified", async () => {
  const r = await call("PATCH", `/help-requests/${crossHelp}/helper-response`, far.token, { decision: "accepted" });
  return { pass: r.data?.request?.status === "Pending Manager" && (await notified(mgr2.token, "HELP_REVIEW_NEEDED", "helpRequest", crossHelp)), detail: msg(r) };
});
await check("Help", "the requester's manager and the requester can't approve it", async () => {
  const byMgr = await call("PATCH", `/help-requests/${crossHelp}/manager-response`, mgr.token, { decision: "approved" });
  const byRequester = await call("PATCH", `/help-requests/${crossHelp}/manager-response`, emp2.token, { decision: "approved" });
  return { pass: byMgr.status === 403 && byRequester.status === 403, detail: `${byMgr.status} / ${byRequester.status}` };
});
await check("Help", "the helper's manager approves; both are notified; the helper joins the task", async () => {
  const r = await call("PATCH", `/help-requests/${crossHelp}/manager-response`, mgr2.token, { decision: "approved", note: "Fine for two days" });
  const task = await call("GET", `/task-assignments/${helpTasks.cross}`, far.token);
  const last = r.data?.request?.history?.at(-1);
  return {
    pass: r.status === 200 && last?.action === "approved" && last?.viaFallback === false && task.status === 200 && (await notified(far.token, "HELP_APPROVED", "helpRequest", crossHelp)),
    detail: `${msg(r)} task=${task.status}`,
  };
});
await check("Help", "the reviewer revokes: the helper loses the task, both are notified", async () => {
  const r = await call("PATCH", `/help-requests/${crossHelp}/revoke`, mgr2.token, { note: "Needed elsewhere" });
  const task = await call("GET", `/task-assignments/${helpTasks.cross}`, far.token);
  return { pass: r.status === 200 && task.status === 404 && (await notified(emp2.token, "HELP_REVOKED", "helpRequest", crossHelp)), detail: `${msg(r)} task=${task.status}` };
});

let hrHelp;
await check("Help", "a helper without a manager: HR reviews (HR inbox), recorded as fallback", async () => {
  const r = await ask(helpTasks.hr, outsider.id);
  hrHelp = r.data?.request?._id;
  await call("PATCH", `/help-requests/${hrHelp}/helper-response`, outsider.token, { decision: "accepted" });
  const inbox = await notified(hr, "HELP_REVIEW_NEEDED", "helpRequest", hrHelp);
  const listed = await call("GET", "/help-requests?view=reviewing", hr);
  const d = await call("PATCH", `/help-requests/${hrHelp}/manager-response`, hr, { decision: "rejected", note: "Not this week" });
  return {
    pass: r.data?.request?.manager === null && inbox && (listed.data?.requests || []).some((x) => x._id === hrHelp) && d.data?.request?.status === "Rejected by Manager" && d.data?.request?.history?.at(-1)?.viaFallback === true,
    detail: `${msg(r)} inbox=${inbox} ${msg(d)}`,
  };
});
await check("Help", "a helper declines; the requester is notified", async () => {
  const r = await ask(helpTasks.cancel, far.id);
  const d = await call("PATCH", `/help-requests/${r.data?.request?._id}/helper-response`, far.token, { decision: "declined", note: "On leave" });
  return { pass: d.data?.request?.status === "Declined by Helper" && (await notified(emp2.token, "HELP_DECLINED", "helpRequest", r.data?.request?._id)), detail: msg(d) };
});
await check("Help", "the requester cancels an open request (the helper is notified); not twice", async () => {
  const r = await ask(helpTasks.cancel, helperEmp.id);
  const id = r.data?.request?._id;
  const byHelper = await call("PATCH", `/help-requests/${id}/cancel`, helperEmp.token);
  const c = await call("PATCH", `/help-requests/${id}/cancel`, emp2.token);
  const again = await call("PATCH", `/help-requests/${id}/cancel`, emp2.token);
  return {
    pass: byHelper.status === 403 && c.status === 200 && again.status === 409 && (await notified(helperEmp.token, "HELP_CANCELLED", "helpRequest", id)),
    detail: `${byHelper.status} ${c.status} ${again.status}`,
  };
});
await check("Help", "listing scope: the outsider sees only their own; HR sees all", async () => {
  const out = await call("GET", "/help-requests", outsider.token);
  const all = await call("GET", "/help-requests", hr);
  const outIds = (out.data?.requests || []).map((x) => x._id);
  return {
    pass: outIds.includes(hrHelp) && !outIds.includes(teamHelp) && [teamHelp, crossHelp, hrHelp].every((id) => (all.data?.requests || []).some((x) => x._id === id)),
    detail: `${out.status} n=${outIds.length} / ${all.status}`,
  };
});

// ---------- Daily activity reports ----------
// emp2 and helperEmp report to mgr; mgr has no manager (HR reviews mgr).
const PAST = addDays(TODAY, -3);
const line = (title, extra = {}) => ({ taskNameSnapshot: `${title} ${RUN}`, description: "Work done", ...extra });
let draftDar;
let pastDar;
let mgrDar;
await check("DAR", "a draft needs no lines; nobody else sees it", async () => {
  const r = await call("POST", "/reports", emp2.token, { reportDate: TODAY, draft: true, workDescription: "Started on billing" });
  draftDar = r.data?.report?._id;
  const list = await call("GET", `/reports?employee=${emp2.id}`, mgr.token);
  const one = await call("GET", `/reports/${draftDar}`, mgr.token);
  const mine = await call("GET", `/reports/${draftDar}`, emp2.token);
  return {
    pass: r.status === 201 && r.data?.report?.overallStatus === "Draft" && !(list.data || []).some((x) => x._id === draftDar) && one.status === 404 && mine.status === 200,
    detail: `${msg(r)} list=${list.status} one=${one.status}`,
  };
});
await check("DAR", "submitting the draft: hours from start and end, history, the manager notified", async () => {
  const r = await call("PUT", `/reports/${draftDar}`, emp2.token, {
    tasks: [line("Billing", { startTime: `${TODAY}T09:00:00+05:30`, endTime: `${TODAY}T11:30:00+05:30` }), line("Calls", { hoursSpent: 1 })],
    completedWork: "Rounding fixed",
  });
  const rep = r.data?.report;
  const steps = (rep?.history || []).map((h) => h.action).join(",");
  return {
    pass: r.status === 200 && rep?.overallStatus === "Submitted" && rep?.totalHours === 3.5 && rep?.workCompleted === "Rounding fixed" && steps === "draft_saved,submitted" && (await notified(mgr.token, "DAR_SUBMITTED", "dailyReport", draftDar)),
    detail: `${msg(r)} hours=${rep?.totalHours} history=${steps}`,
  };
});
await check("DAR", "more than 24 hours, a future date and a second report for one day are refused", async () => {
  const big = await call("POST", "/reports", emp2.token, { reportDate: addDays(TODAY, -1), tasks: [line("A", { hoursSpent: 20 }), line("B", { hoursSpent: 5 })] });
  const future = await call("POST", "/reports", emp2.token, { reportDate: addDays(TODAY, 1), draft: true });
  const twice = await call("POST", "/reports", emp2.token, { reportDate: TODAY, tasks: [line("Again")] });
  return { pass: big.status === 400 && future.status === 400 && twice.status === 409, detail: `${big.status} ${future.status} ${twice.status}` };
});
await check("DAR", "linked tasks: one's own or one helps on; not someone else's", async () => {
  const helper = await call("POST", "/reports", helperEmp.token, { reportDate: TODAY, tasks: [{ taskAssignment: helpTasks.team, description: "Helped" }] });
  const other = await call("POST", "/reports", outsider.token, { reportDate: TODAY, tasks: [{ taskAssignment: helpTasks.team, description: "Not mine" }] });
  return { pass: helper.status === 201 && other.status === 400, detail: `${msg(helper)} / ${other.status}` };
});
await check("DAR", "a past day submitted after its deadline is marked late", async () => {
  const r = await call("POST", "/reports", emp2.token, { reportDate: PAST, tasks: [line("Old work", { hoursSpent: 6 })] });
  pastDar = r.data?.report?._id;
  return { pass: r.status === 201 && r.data?.report?.isLate === true && r.data?.report?.lateMinutes > 0, detail: msg(r) };
});
await check("DAR", "the employee can't review; another team's manager can't", async () => {
  const own = await call("POST", `/reports/${pastDar}/review`, emp2.token, { decision: "approved" });
  const other = await call("POST", `/reports/${pastDar}/review`, mgr2.token, { decision: "approved" });
  return { pass: own.status === 403 && other.status === 403, detail: `${own.status} / ${other.status}` };
});
await check("DAR", "a revision needs remarks; sent back with a line remark, the employee notified", async () => {
  const bare = await call("POST", `/reports/${pastDar}/review`, mgr.token, { decision: "revision" });
  const rep = (await call("GET", `/reports/${pastDar}`, mgr.token)).data?.report;
  const r = await call("POST", `/reports/${pastDar}/review`, mgr.token, {
    decision: "revision",
    remarks: "Split the six hours",
    lineRemarks: [{ taskEntryId: rep?.tasks?.[0]?._id, remarks: "Which tickets?" }],
  });
  const out = r.data?.report;
  return {
    pass: bare.status === 400 && out?.overallStatus === "Revision Required" && out?.tasks?.[0]?.review?.remarks === "Which tickets?" && (await notified(emp2.token, "DAR_REVISION_REQUESTED", "dailyReport", pastDar)),
    detail: `${bare.status} ${msg(r)}`,
  };
});
await check("DAR", "resubmitted on a later day: the late flag stays, the manager notified", async () => {
  const r = await call("PUT", `/reports/${pastDar}`, emp2.token, { tasks: [line("Ticket 101", { hoursSpent: 4 }), line("Ticket 102", { hoursSpent: 2 })] });
  const steps = (r.data?.report?.history || []).map((h) => h.action).join(",");
  return {
    pass: r.status === 200 && r.data?.report?.overallStatus === "Submitted" && r.data?.report?.isLate === true && steps.endsWith("revision_requested,resubmitted") && (await notified(mgr.token, "DAR_RESUBMITTED", "dailyReport", pastDar)),
    detail: `${msg(r)} ${steps}`,
  };
});
await check("DAR", "files: the employee adds one; the manager downloads it, the outsider can't; only the uploader removes", async () => {
  const up = await upload(`/reports/${pastDar}/attachments`, emp2.token, "tickets.pdf", "application/pdf", "%PDF-1.4 dar");
  const fid = up.data?.attachment?._id;
  const dl = await callRaw(`/reports/${pastDar}/attachments/${fid}`, mgr.token);
  const out = await callRaw(`/reports/${pastDar}/attachments/${fid}`, outsider.token);
  const byMgr = await call("DELETE", `/reports/${pastDar}/attachments/${fid}`, mgr.token);
  return { pass: up.status === 201 && dl.status === 200 && out.status === 404 && byMgr.status === 403, detail: `${up.status} ${dl.status} ${out.status} ${msg(byMgr)}` };
});
await check("DAR", "approved: locked for edits and files; the employee notified", async () => {
  const r = await call("POST", `/reports/${pastDar}/review`, mgr.token, { decision: "approved" });
  const again = await call("POST", `/reports/${pastDar}/review`, mgr.token, { decision: "rejected", remarks: "Too late" });
  const edit = await call("PUT", `/reports/${pastDar}`, emp2.token, { challenges: "x" });
  const file = await upload(`/reports/${pastDar}/attachments`, emp2.token, "late.pdf", "application/pdf", "%PDF-1.4");
  return {
    pass: r.data?.report?.overallStatus === "Approved" && again.status === 409 && edit.status === 403 && file.status === 400 && (await notified(emp2.token, "DAR_APPROVED", "dailyReport", pastDar)),
    detail: `${msg(r)} ${again.status} ${edit.status} ${file.status}`,
  };
});
await check("DAR", "a manager writes their own DAR (HR inbox notified), can't review it; HR can", async () => {
  const r = await call("POST", "/reports", mgr.token, { reportDate: TODAY, tasks: [line("Team planning", { hoursSpent: 2 })] });
  mgrDar = r.data?.report?._id;
  const own = await call("POST", `/reports/${mgrDar}/review`, mgr.token, { decision: "approved" });
  const inbox = await notified(hr, "DAR_SUBMITTED", "dailyReport", mgrDar);
  const byHr = await call("POST", `/reports/${mgrDar}/review`, hr, { decision: "approved" });
  return { pass: r.status === 201 && own.status === 403 && inbox && byHr.status === 200, detail: `${msg(r)} own=${own.status} inbox=${inbox} hr=${byHr.status}` };
});
await check("DAR", "listing scope: the manager sees the team's, the outsider only their own", async () => {
  const m = await call("GET", "/reports", mgr.token);
  const o = await call("GET", "/reports", outsider.token);
  const other = await call("GET", `/reports?employee=${emp2.id}`, outsider.token);
  const late = await call("GET", "/reports?late=true", mgr.token);
  return {
    pass: (m.data || []).some((x) => x._id === pastDar) && !(o.data || []).some((x) => x._id === pastDar) && other.status === 403 && (late.data || []).every((x) => x.isLate === true),
    detail: `${m.status} ${o.status} ${other.status} late=${(late.data || []).length}`,
  };
});
await check("DAR", "my status: 7 days, the late day shows as approved", async () => {
  const r = await call("GET", "/reports/me/status", emp2.token);
  const day = (r.data?.days || []).find((d) => d.date === PAST);
  return { pass: r.status === 200 && r.data?.days?.length === 7 && day?.status === "approved" && day?.report?.isLate === true, detail: `${msg(r)} ${day?.status}` };
});
await check("DAR", "weekly report for the team and its CSV; an employee can't ask for someone else", async () => {
  const r = await call("GET", `/reports/summary?week=${PAST}`, mgr.token);
  const row = (r.data?.rows || []).find((x) => x.employee._id === emp2.id);
  const csv = await callRaw(`/reports/summary?week=${PAST}&format=csv`, mgr.token);
  const other = await call("GET", `/reports/summary?week=${PAST}&employee=${mgr.id}`, emp2.token);
  return {
    pass: r.status === 200 && row?.submitted >= 1 && row?.late >= 1 && row?.days?.length === 7 && csv.type.includes("text/csv") && csv.text.includes("DARs due") && other.status === 403,
    detail: `${msg(r)} submitted=${row?.submitted} csv=${csv.status} other=${other.status}`,
  };
});
await check("DAR", "monthly report for HR covers the organisation", async () => {
  const r = await call("GET", `/reports/summary?month=${PAST.slice(0, 7)}`, hr);
  const ids = (r.data?.rows || []).map((x) => x.employee._id);
  return { pass: r.status === 200 && r.data?.period === "month" && ids.includes(emp2.id) && ids.includes(mgr.id), detail: `${msg(r)} rows=${ids.length}` };
});

// ---------- Work breakdown (docs/WORK_BREAKDOWN.md) ----------
// emp2 owns a task and a daily report; mgr is their manager; helperEmp
// helps on helpTasks.team; outsider is another employee.
const WB_DAY = addDays(TODAY, -2);
const wbTask = await ownTask("Breakdown");
const wbAdd = (token, body) => call("POST", "/work-entries", token, body);
const wbList = (token, query) => call("GET", `/work-entries?${new URLSearchParams(query)}`, token);
const wb = {};
await check("Work breakdown", "the owner adds three levels; totals count the top level's time once", async () => {
  const top = await wbAdd(emp2.token, { task: wbTask, text: "Client onboarding", date: WB_DAY, startTime: "10:00", endTime: "12:00", employeeRemark: "Went well" });
  wb.top = top.data?.entry?._id;
  const child = await wbAdd(emp2.token, { task: wbTask, parentEntry: wb.top, text: "Kick-off call", date: WB_DAY, startTime: "10:00", endTime: "11:00" });
  wb.child = child.data?.entry?._id;
  const grand = await wbAdd(emp2.token, { task: wbTask, parentEntry: wb.child, text: "Agenda", date: WB_DAY, startTime: "10:00", endTime: "10:15" });
  const list = await wbList(emp2.token, { task: wbTask });
  const root = list.data?.summary?.root;
  return {
    pass: top.status === 201 && child.status === 201 && grand.status === 201 && grand.data?.entry?.depth === 3 && root?.count === 1 && root?.allCount === 3 && root?.minutes === 120 && list.data?.access?.canAdd === true,
    detail: `${top.status} ${child.status} ${msg(grand)} root=${JSON.stringify(root)}`,
  };
});
await check("Work breakdown", "a sub-entry outside its parent's time is refused; an overlap saves with a warning", async () => {
  const outside = await wbAdd(emp2.token, { task: wbTask, parentEntry: wb.top, text: "Late", date: WB_DAY, startTime: "11:30", endTime: "12:30" });
  const overlap = await wbAdd(emp2.token, { task: wbTask, parentEntry: wb.top, text: "Notes", date: WB_DAY, startTime: "10:30", endTime: "11:15", helped: true, helpers: [helperEmp.id] });
  wb.overlap = overlap.data?.entry?._id;
  return {
    pass: outside.status === 400 && overlap.status === 201 && overlap.data?.warnings?.length === 1 && overlap.data?.entry?.helpers?.length === 1,
    detail: `${msg(outside)} ${overlap.status} warnings=${overlap.data?.warnings?.length}`,
  };
});
await check("Work breakdown", "another employee gets 404 on reading, adding, changing and deleting", async () => {
  const read = await wbList(outsider.token, { task: wbTask });
  const add = await wbAdd(outsider.token, { task: wbTask, text: "Mine", date: WB_DAY, startTime: "09:00", endTime: "09:30" });
  const edit = await call("PATCH", `/work-entries/${wb.top}`, outsider.token, { text: "Changed" });
  const del = await call("DELETE", `/work-entries/${wb.top}`, outsider.token);
  const sum = await call("GET", `/work-entries/summary?tasks=${wbTask}`, outsider.token);
  return {
    pass: read.status === 404 && add.status === 404 && edit.status === 404 && del.status === 404 && sum.status === 200 && !sum.data?.tasks?.[wbTask],
    detail: `${read.status} ${add.status} ${edit.status} ${del.status} summary=${JSON.stringify(sum.data?.tasks)}`,
  };
});
await check("Work breakdown", "the manager reads and remarks (who and when) but doesn't add; the employee can't remark", async () => {
  const list = await wbList(mgr.token, { task: wbTask });
  const add = await wbAdd(mgr.token, { task: wbTask, text: "No", date: WB_DAY, startTime: "09:00", endTime: "09:30" });
  const remark = await call("PATCH", `/work-entries/${wb.top}/manager-remark`, mgr.token, { managerRemark: "Good start" });
  const own = await call("PATCH", `/work-entries/${wb.top}/manager-remark`, emp2.token, { managerRemark: "Me" });
  const e = remark.data?.entry;
  return {
    pass: list.status === 200 && list.data?.access?.canRemark === true && list.data?.access?.canAdd === false && add.status === 403 && remark.status === 200 && e?.managerRemark === "Good start" && Boolean(e?.managerRemarkBy?.name) && Boolean(e?.managerRemarkAt) && own.status === 403,
    detail: `${list.status} add=${add.status} ${msg(remark)} own=${own.status}`,
  };
});
await check("Work breakdown", "a helper adds on the task they help with, but can't change the owner's entry", async () => {
  const ownerEntry = await wbAdd(emp2.token, { task: helpTasks.team, text: "Owner work", date: WB_DAY, startTime: "14:00", endTime: "15:00" });
  const mine = await wbAdd(helperEmp.token, { task: helpTasks.team, text: "Helped with data", date: WB_DAY, startTime: "15:00", endTime: "15:30" });
  const edit = await call("PATCH", `/work-entries/${ownerEntry.data?.entry?._id}`, helperEmp.token, { text: "Changed" });
  return { pass: ownerEntry.status === 201 && mine.status === 201 && edit.status === 403, detail: `${ownerEntry.status} ${msg(mine)} edit=${edit.status}` };
});
await check("Work breakdown", "deleting an entry with sub-entries needs confirmation, then the branch goes", async () => {
  const blocked = await call("DELETE", `/work-entries/${wb.top}`, emp2.token);
  const ok = await call("DELETE", `/work-entries/${wb.top}?withChildren=1`, emp2.token);
  const list = await wbList(emp2.token, { task: wbTask });
  return {
    pass: blocked.status === 409 && ok.status === 200 && ok.data?.deleted?.length === 4 && list.data?.entries?.length === 0,
    detail: `${msg(blocked)} ${ok.status} deleted=${ok.data?.deleted?.length} left=${list.data?.entries?.length}`,
  };
});
// Plans (docs/WORK_BREAKDOWN.md, "Plans"): To do / Done on a task.
await check("Work breakdown", "plans: To do without times, also after the due date (warning); totals count done and planned apart", async () => {
  const first = await wbAdd(emp2.token, { task: wbTask, status: "todo", text: "Draft the agenda", date: TODAY });
  const second = await wbAdd(emp2.token, { task: wbTask, status: "todo", text: "Book the room", date: addDays(TODAY, 2) }); // future, no times
  const late = await wbAdd(emp2.token, { task: wbTask, status: "todo", text: "Follow up", date: addDays(D(5), 3), startTime: "10:00", endTime: "11:00" });
  const doneOne = await wbAdd(emp2.token, { task: wbTask, status: "done", text: "Called the client", date: WB_DAY, startTime: "09:00", endTime: "09:30" });
  const planThatDay = await wbAdd(emp2.token, { task: wbTask, status: "todo", text: "Planned that day", date: WB_DAY });
  wb.first = first.data?.entry?._id;
  wb.second = second.data?.entry?._id;
  wb.late = late.data?.entry?._id;
  const sum = (await call("GET", `/work-entries/summary?tasks=${wbTask}`, emp2.token)).data?.tasks?.[wbTask];
  return {
    pass:
      first.status === 201 && first.data?.entry?.status === "todo" && first.data?.entry?.startTime === null &&
      second.status === 201 && second.data?.entry?.date === addDays(TODAY, 2) && second.data?.entry?.startTime === null &&
      late.status === 201 && /after the task's due date/.test((late.data?.warnings || []).join(" ")) &&
      doneOne.status === 201 && planThatDay.status === 201 &&
      sum?.allCount === 5 && sum?.doneCount === 1 && sum?.doneMinutes === 30 && sum?.plannedMinutes === 60,
    detail: `${first.status} ${late.status} warn=${(late.data?.warnings || []).length} sum=${JSON.stringify(sum)}`.slice(0, 160),
  };
});
await check("Work breakdown", "plans: ticking Done needs times and no future; only who added it ticks it; moving reorders plans without a time", async () => {
  const noTimes = await call("PATCH", `/work-entries/${wb.first}`, emp2.token, { status: "done" });
  const future = await call("PATCH", `/work-entries/${wb.late}`, emp2.token, { status: "done" });
  const futureNoTimes = await call("PATCH", `/work-entries/${wb.second}`, emp2.token, { status: "done" });
  const futureWithTimes = await call("PATCH", `/work-entries/${wb.second}`, emp2.token, { status: "done", startTime: "09:00", endTime: "10:00" });
  const byManager = await call("PATCH", `/work-entries/${wb.first}`, mgr.token, { status: "done", date: WB_DAY, startTime: "11:00", endTime: "11:30" });
  const tick = await call("PATCH", `/work-entries/${wb.first}`, emp2.token, { status: "done", date: WB_DAY, startTime: "11:00", endTime: "11:30" });
  const move = await call("PATCH", `/work-entries/${wb.second}/move`, emp2.token, { direction: "up" });
  const moveTimed = await call("PATCH", `/work-entries/${wb.late}/move`, emp2.token, { direction: "up" });
  const outsiderMove = await call("PATCH", `/work-entries/${wb.second}/move`, outsider.token, { direction: "down" });
  return {
    pass:
      noTimes.status === 400 && future.status === 400 && futureNoTimes.status === 400 && futureWithTimes.status === 400 && byManager.status === 403 &&
      tick.status === 200 && tick.data?.entry?.status === "done" && Boolean(tick.data?.entry?.doneAt) && tick.data?.entry?.doneBy?.name &&
      move.status === 400 /* the only untimed plan left on that date */ && moveTimed.status === 400 && outsiderMove.status === 404,
    detail: `noTimes=${noTimes.status} future=${future.status}/${futureNoTimes.status}/${futureWithTimes.status} mgr=${byManager.status} tick=${tick.status} move=${move.status} timed=${moveTimed.status} outsider=${outsiderMove.status}`,
  };
});
await check("Work breakdown", "plans: plans without a time move up and down among themselves", async () => {
  const day = addDays(TODAY, 1);
  const a = await wbAdd(emp2.token, { task: wbTask, status: "todo", text: "Step A", date: day });
  const b = await wbAdd(emp2.token, { task: wbTask, status: "todo", text: "Step B", date: day });
  const c = await wbAdd(emp2.token, { task: wbTask, status: "todo", text: "Step C", date: day });
  const order = async () => ((await wbList(emp2.token, { task: wbTask })).data?.entries || []).filter((e) => e.date === day).map((e) => e.text.slice(-1)).join("");
  const start = await order();
  const up = await call("PATCH", `/work-entries/${c.data?.entry?._id}/move`, emp2.token, { direction: "up" });
  const afterUp = await order();
  const down = await call("PATCH", `/work-entries/${a.data?.entry?._id}/move`, emp2.token, { direction: "down" });
  const afterDown = await order();
  const lastDown = await call("PATCH", `/work-entries/${b.data?.entry?._id}/move`, emp2.token, { direction: "down" });
  return {
    pass: a.status === 201 && start === "ABC" && up.status === 200 && afterUp === "ACB" && down.status === 200 && afterDown === "CAB" && lastDown.status === 400,
    detail: `${start} up=${up.status} ${afterUp} down=${down.status} ${afterDown} last=${lastDown.status}`,
  };
});
let wbDar;
let wbLine;
await check("Work breakdown", "a daily report line: done entries on the report date; the linked task's done ones (not its plans) shown read-only", async () => {
  const report = await call("POST", "/reports", emp2.token, { reportDate: WB_DAY, draft: true, tasks: [{ taskAssignment: wbTask, description: "Onboarding" }] });
  wbDar = report.data?.report?._id;
  wbLine = report.data?.report?.tasks?.[0]?._id;
  await wbAdd(emp2.token, { task: wbTask, text: "Prepared the welcome pack", date: WB_DAY, startTime: "13:00", endTime: "13:30" });
  const add = await wbAdd(emp2.token, { report: wbDar, line: wbLine, text: "Sent the welcome mail", startTime: "13:30", endTime: "13:45" });
  const list = await wbList(emp2.token, { report: wbDar, line: wbLine });
  return {
    // From the task: its three done breakdowns of that day, not the plan dated that day.
    pass:
      report.status === 201 && add.status === 201 && add.data?.entry?.date === WB_DAY && add.data?.entry?.status === "done" && list.data?.entries?.length === 1 &&
      list.data?.fromTask?.entries?.length === 3 && list.data.fromTask.entries.every((e) => e.status === "done"),
    detail: `${msg(report)} add=${msg(add)} fromTask=${list.data?.fromTask?.entries?.length}`,
  };
});
await check("Work breakdown", "the line keeps its id through submit; read-only but the manager can remark; revision: editable again, still the same line", async () => {
  const submit = await call("PUT", `/reports/${wbDar}`, emp2.token, { tasks: [{ _id: wbLine, taskAssignment: wbTask, description: "Onboarding", hoursSpent: 1 }] });
  const line = submit.data?.report?.tasks?.[0]?._id || wbLine;
  const locked = await wbAdd(emp2.token, { report: wbDar, line, text: "Too late", startTime: "14:00", endTime: "14:15" });
  const entryId = (await wbList(mgr.token, { report: wbDar, line })).data?.entries?.[0]?._id;
  const remark = await call("PATCH", `/work-entries/${entryId}/manager-remark`, mgr.token, { managerRemark: "Fine" });
  const review = await call("POST", `/reports/${wbDar}/review`, mgr.token, { decision: "revision", remarks: "Add the times" });
  const again = await wbAdd(emp2.token, { report: wbDar, line, text: "Follow-up", startTime: "14:00", endTime: "14:15" });
  const resubmit = await call("PUT", `/reports/${wbDar}`, emp2.token, { tasks: [{ _id: line, taskAssignment: wbTask, description: "Onboarding, with times", hoursSpent: 1 }] });
  const after = await wbList(emp2.token, { report: wbDar, line });
  const sameLine = String(line) === String(wbLine) && String(resubmit.data?.report?.tasks?.[0]?._id) === String(wbLine);
  return {
    pass: submit.status === 200 && sameLine && Boolean(entryId) && locked.status === 400 && remark.status === 200 && review.status === 200 && again.status === 201 && resubmit.status === 200 && after.data?.entries?.length === 2,
    detail: `same=${sameLine} submit=${submit.status} locked=${locked.status} remark=${remark.status} review=${review.status} again=${again.status} resubmit=${resubmit.status} entries=${after.data?.entries?.length}`.slice(0, 160),
  };
});

// ---------- Performance reviews ----------
// emp2 and helperEmp report to mgr; far reports to mgr2.
const PERIOD = addDays(`${TODAY.slice(0, 7)}-01`, -1).slice(0, 7); // last month
const allRatings = (rating) =>
  ["taskCompletion", "quality", "productivity", "punctuality", "teamwork", "communication", "responsibility", "goalAchievement"].map((criterion) => ({ criterion, rating }));
let perf;
await check("Performance", "a manager opens a review for the team; the employee is notified; twice, one's own or the future refused", async () => {
  const r = await call("POST", "/performance/reviews", mgr.token, { employeeId: emp2.id, periodKey: PERIOD });
  perf = r.data?.review?._id;
  const twice = await call("POST", "/performance/reviews", mgr.token, { employeeId: emp2.id, periodKey: PERIOD });
  const own = await call("POST", "/performance/reviews", mgr.token, { employeeId: mgr.id, periodKey: PERIOD });
  const future = await call("POST", "/performance/reviews", mgr.token, { employeeId: emp2.id, periodKey: addDays(TODAY, 40).slice(0, 7) });
  const other = await call("POST", "/performance/reviews", mgr.token, { employeeId: far.id, periodKey: PERIOD });
  return {
    pass: r.status === 201 && r.data?.review?.status === "Self Assessment" && twice.status === 409 && own.status === 403 && future.status === 400 && other.status === 403 && (await notified(emp2.token, "PERF_REVIEW_OPENED", "performanceReview", perf)),
    detail: `${msg(r)} twice=${twice.status} own=${own.status} future=${future.status} other=${other.status}`,
  };
});
await check("Performance", "visibility: the employee and the manager see it, the outsider doesn't", async () => {
  const mine = await call("GET", `/performance/reviews/${perf}`, emp2.token);
  const team = await call("GET", "/performance/reviews?view=team", mgr.token);
  const out = await call("GET", `/performance/reviews/${perf}`, outsider.token);
  return {
    pass: mine.status === 200 && (team.data?.reviews || []).some((x) => x._id === perf) && out.status === 404 && mine.data?.facts?.dar !== undefined,
    detail: `${mine.status} team=${team.status} out=${out.status}`,
  };
});
await check("Performance", "facts show no data as null, never as zero", async () => {
  const r = await call("GET", `/performance/reviews/${perf}`, mgr.token);
  const f = r.data?.facts;
  const ok = (group, rate) => (group?.noData ? group[rate] === null : group?.[rate] === null || typeof group?.[rate] === "number");
  return { pass: r.status === 200 && ok(f?.tasks, "onTimeRate") && ok(f?.attendance, "punctualityRate") && ok(f?.dar, "submissionRate"), detail: JSON.stringify({ t: f?.tasks?.onTimeRate, a: f?.attendance?.punctualityRate, d: f?.dar?.submissionRate }) };
});
await check("Performance", "the manager can't evaluate before the self-assessment without a reason", async () => {
  const r = await call("PATCH", `/performance/reviews/${perf}/evaluation`, mgr.token, { ratings: allRatings(4), overallRating: 4 });
  return { pass: r.status === 409, detail: msg(r) };
});
await check("Performance", "self-assessment: a draft, then submit needs all eight; the manager notified", async () => {
  const draft = await call("PATCH", `/performance/reviews/${perf}/self`, emp2.token, { ratings: [{ criterion: "quality", rating: 4 }], achievements: "Shipped billing" });
  const early = await call("PATCH", `/performance/reviews/${perf}/self`, emp2.token, { submit: true });
  const r = await call("PATCH", `/performance/reviews/${perf}/self`, emp2.token, { ratings: allRatings(4), submit: true });
  return {
    pass: draft.status === 200 && early.status === 400 && r.data?.review?.status === "Manager Evaluation" && (await notified(mgr.token, "PERF_SELF_SUBMITTED", "performanceReview", perf)),
    detail: `${draft.status} ${early.status} ${msg(r)}`,
  };
});
await check("Performance", "nobody evaluates their own review; another team's manager can't", async () => {
  const own = await call("PATCH", `/performance/reviews/${perf}/evaluation`, emp2.token, { ratings: allRatings(5), overallRating: 5 });
  const other = await call("PATCH", `/performance/reviews/${perf}/evaluation`, mgr2.token, { ratings: allRatings(5), overallRating: 5 });
  return { pass: own.status === 403 && [403, 404].includes(other.status), detail: `${own.status} / ${other.status}` };
});
await check("Performance", "evaluation: overall rating required; submitted with goals and a plan; HR inbox notified; hidden from the employee", async () => {
  const bare = await call("PATCH", `/performance/reviews/${perf}/evaluation`, mgr.token, { ratings: allRatings(3), submit: true });
  const r = await call("PATCH", `/performance/reviews/${perf}/evaluation`, mgr.token, {
    ratings: allRatings(3),
    overallRating: 4,
    comments: "Solid month",
    goals: [{ title: `Lead the release ${RUN}`, targetDate: addDays(TODAY, 30) }],
    improvementPlan: { areas: "Estimates", actions: "Weekly check-ins" },
    submit: true,
  });
  const mine = await call("GET", `/performance/reviews/${perf}`, emp2.token);
  return {
    pass: bare.status === 400 && r.data?.review?.status === "HR Review" && r.data?.review?.managerEvaluation?.averageRating === 3 && mine.data?.review?.managerEvaluation?.hidden === true && (await notified(hr, "PERF_EVALUATED", "performanceReview", perf)),
    detail: `${bare.status} ${msg(r)} hidden=${mine.data?.review?.managerEvaluation?.hidden}`,
  };
});
await check("Performance", "HR returns with comments (the manager notified); the manager resubmits; HR completes", async () => {
  const byMgr = await call("PATCH", `/performance/reviews/${perf}/hr`, mgr.token, { decision: "complete" });
  const bare = await call("PATCH", `/performance/reviews/${perf}/hr`, hr, { decision: "return" });
  const back = await call("PATCH", `/performance/reviews/${perf}/hr`, hr, { decision: "return", comments: "Add examples" });
  const returned = await notified(mgr.token, "PERF_RETURNED", "performanceReview", perf);
  const again = await call("PATCH", `/performance/reviews/${perf}/evaluation`, mgr.token, { comments: "Solid month: billing, invoices", submit: true });
  const done = await call("PATCH", `/performance/reviews/${perf}/hr`, hr, { decision: "complete", finalRating: 4 });
  return {
    pass: byMgr.status === 403 && bare.status === 400 && back.data?.review?.status === "Manager Evaluation" && returned && again.data?.review?.status === "HR Review" && done.data?.review?.status === "Completed" && done.data?.review?.finalRating === 4,
    detail: `${byMgr.status} ${bare.status} ${back.status} returned=${returned} ${again.status} ${msg(done)}`,
  };
});
await check("Performance", "completed: the employee sees the evaluation and is notified; the history has every step", async () => {
  const r = await call("GET", `/performance/reviews/${perf}`, emp2.token);
  const steps = (r.data?.review?.history || []).map((h) => h.action).join(",");
  return {
    pass: r.data?.review?.managerEvaluation?.overallRating === 4 && r.data?.review?.finalRating === 4 && steps === "opened,self_saved,self_submitted,evaluated,returned,evaluated,completed" && (await notified(emp2.token, "PERF_COMPLETED", "performanceReview", perf)),
    detail: steps,
  };
});
await check("Performance", "HR evaluates in place of a manager; that HR user can't then complete it", async () => {
  const open = await call("POST", "/performance/reviews", hr, { employeeId: far.id, periodKey: PERIOD });
  const id = open.data?.review?._id;
  const ev = await call("PATCH", `/performance/reviews/${id}/evaluation`, hr, { skipSelf: true, skipNote: "Smoke: no self-assessment", ratings: allRatings(4), overallRating: 4, submit: true });
  const done = await call("PATCH", `/performance/reviews/${id}/hr`, hr, { decision: "complete" });
  const cancel = await call("PATCH", `/performance/reviews/${id}/cancel`, hr, { reason: "Smoke clean-up" });
  return {
    pass: open.status === 201 && ev.data?.review?.managerEvaluation?.viaFallback === true && done.status === 403 && cancel.status === 200,
    detail: `${open.status} ${msg(ev)} done=${done.status} cancel=${cancel.status}`,
  };
});
await check("Performance", "a cancel needs a reason; the employee is notified", async () => {
  const open = await call("POST", "/performance/reviews", mgr.token, { employeeId: helperEmp.id, periodKey: PERIOD });
  const id = open.data?.review?._id;
  const bare = await call("PATCH", `/performance/reviews/${id}/cancel`, mgr.token, {});
  const r = await call("PATCH", `/performance/reviews/${id}/cancel`, mgr.token, { reason: "Opened by mistake" });
  return { pass: bare.status === 400 && r.data?.review?.status === "Cancelled" && (await notified(helperEmp.token, "PERF_CANCELLED", "performanceReview", id)), detail: `${bare.status} ${msg(r)}` };
});
await check("Performance", "team report and CSV: the team's rows without the manager's; an employee can't", async () => {
  const r = await call("GET", `/performance/report?period=${PERIOD}`, mgr.token);
  const row = (r.data?.rows || []).find((x) => x.employee._id === emp2.id);
  const self = (r.data?.rows || []).some((x) => x.employee._id === mgr.id);
  const csv = await callRaw(`/performance/report?period=${PERIOD}&format=csv`, mgr.token);
  const emp = await call("GET", `/performance/report?period=${PERIOD}`, emp2.token);
  return {
    pass: r.status === 200 && row?.status === "Completed" && row?.finalRating === 4 && !self && csv.type.includes("text/csv") && csv.text.includes("On-time rate") && emp.status === 403,
    detail: `${msg(r)} row=${row?.status} self=${self} csv=${csv.status} emp=${emp.status}`,
  };
});
await check("Performance", "earlier ratings: daily entry retired (410), history still readable", async () => {
  const daily = await call("POST", "/performance/manager/daily", mgr.token, { employeeId: emp2.id, date: TODAY, rating: 8, reasoning: "Good day of work" });
  const mine = await call("GET", "/performance/me", emp2.token);
  const team = await call("GET", "/performance/manager/team-reviews", mgr.token);
  return { pass: daily.status === 410 && mine.status === 200 && team.status === 200, detail: `${daily.status} ${mine.status} ${team.status}` };
});

// ---------- Dashboards ----------
await check("Dashboard", "an employee: own tasks, DAR, hours, help and review; no team or organisation", async () => {
  const r = await call("GET", "/dashboard/work", emp2.token);
  const me = r.data?.me;
  return {
    pass: r.status === 200 && typeof me?.tasks?.open === "number" && me?.dar?.week?.length === 7 && me?.hours?.days?.length === 7 && me?.help && "open" in (me?.performance || {}) && !r.data.team && !r.data.org,
    detail: `${r.status} open=${me?.tasks?.open} dar=${me?.dar?.today} team=${Boolean(r.data?.team)} org=${Boolean(r.data?.org)}`,
  };
});
await check("Dashboard", "a manager: the team without themselves, overdue, DAR status, productivity, reviews", async () => {
  const r = await call("GET", "/dashboard/work", mgr.token);
  const t = r.data?.team;
  const names = (t?.productivity?.rows || []).map((x) => x.employee._id);
  return {
    pass: r.status === 200 && t?.size >= 2 && names.includes(emp2.id) && !names.includes(mgr.id) && typeof t?.tasks?.overdue === "number" && t?.dar?.yesterday && t?.help && t?.performance?.byStatus && !r.data.org,
    detail: `${r.status} size=${t?.size} overdue=${t?.tasks?.overdue} perf=${JSON.stringify(t?.performance?.byStatus)}`,
  };
});
await check("Dashboard", "HR: organisation statistics, productivity by department, pending reviews, team comparison", async () => {
  const r = await call("GET", "/dashboard/work", hr);
  const o = r.data?.org;
  return {
    pass: r.status === 200 && o?.size > 0 && typeof o?.tasks?.completedThisMonth === "number" && Array.isArray(o?.productivity?.departments) && typeof o?.performance?.awaitingHr === "number" && Array.isArray(o?.performance?.comparison?.departments) && typeof o?.pending?.leaves === "number",
    detail: `${r.status} size=${o?.size} depts=${o?.productivity?.departments?.length} awaitingHr=${o?.performance?.awaitingHr}`,
  };
});
await check("Dashboard", "the summary dashboard follows the attendance scope", async () => {
  const [e, m, h] = [await call("GET", "/dashboard", emp2.token), await call("GET", "/dashboard", mgr.token), await call("GET", "/dashboard", hr)];
  return { pass: e.data?.role === "employee" && m.data?.role === "manager" && h.data?.role === "hr", detail: `${e.data?.role} ${m.data?.role} ${h.data?.role}` };
});

// ---------- Home dashboard (docs/HOME_DASHBOARD.md) ----------
await check("Home dashboard", "overview and calendar need a signed-in user", async () => {
  const statuses = [(await call("GET", "/dashboard/overview", null)).status, (await call("GET", "/dashboard/calendar", null)).status];
  return { pass: statuses.every((s) => s === 401), detail: statuses.join(" ") };
});
await check("Home dashboard", "an employee gets no organisation or team numbers (403)", async () => {
  const o = await call("GET", "/dashboard/overview", emp2.token);
  const c = await call("GET", `/dashboard/calendar?month=${TODAY.slice(0, 7)}`, emp2.token);
  return { pass: o.status === 403 && c.status === 403 && o.data?.counts === undefined && c.data?.presentByDate === undefined, detail: `${msg(o)} | ${msg(c)}` };
});
let homeOrgExpected = null;
await check("Home dashboard", "HR: organisation numbers for today, 7 present days, 6 hours days, departments", async () => {
  const r = await call("GET", `/dashboard/overview?date=${TODAY}`, hr);
  homeOrgExpected = r.data?.counts?.expected ?? null;
  return expect(r, 200, (d) =>
    d.level === "org" && d.date === TODAY &&
    ["expected", "onLeave"].every((k) => typeof d.counts?.[k] === "number") &&
    Array.isArray(d.presentByDay) && d.presentByDay.length === 7 && d.presentByDay.every((x) => x.office === null && x.remote === null) &&
    Array.isArray(d.hoursByDay) && d.hoursByDay.length === 6 &&
    Array.isArray(d.departments));
});
await check("Home dashboard", "a manager: their team only, fewer people than the organisation", async () => {
  const r = await call("GET", `/dashboard/overview?date=${TODAY}`, mgr.token);
  return expect(r, 200, (d) => d.level === "team" && typeof d.counts?.expected === "number" && homeOrgExpected !== null && d.counts.expected < homeOrgExpected);
});
await check("Home dashboard", "a future day: no attendance numbers, approved leave still counted", async () => {
  const r = await call("GET", `/dashboard/overview?date=${addDays(TODAY, 30)}`, hr);
  return expect(r, 200, (d) => d.day?.future === true && d.counts?.present === null && d.counts?.late === null && typeof d.counts?.onLeave === "number");
});
await check("Home dashboard", "bad date and bad month are refused (400)", async () => {
  const a = await call("GET", "/dashboard/overview?date=2026-13-40", hr);
  const b = await call("GET", "/dashboard/calendar?month=2026-1", hr);
  return { pass: a.status === 400 && b.status === 400, detail: `${msg(a)} | ${msg(b)}` };
});
await check("Home dashboard", "calendar: holidays, announcements, important tasks and present per past day", async () => {
  const r = await call("GET", `/dashboard/calendar?month=${TODAY.slice(0, 7)}`, hr);
  return expect(r, 200, (d) =>
    d.month === TODAY.slice(0, 7) && ["holidays", "announcements", "tasks"].every((k) => Array.isArray(d[k])) &&
    d.presentByDate && typeof d.presentByDate === "object" && Object.keys(d.presentByDate).every((date) => date <= TODAY));
});
// Part D: the employee version (own month only).
await check("Home dashboard", "employee version: own month, same counts as the Attendance page, nothing about other people", async () => {
  const month = TODAY.slice(0, 7);
  const r = await call("GET", `/dashboard/me?month=${month}`, emp2.token);
  const a = await call("GET", `/attendance/me?month=${month}`, emp2.token);
  const text = JSON.stringify(r.data || {});
  const others = [mgr.id, hr2.id].filter(Boolean).map(String);
  const leaks = ["counts", "departments", "presentByDate", "presentByDay", "assignee"].filter((k) => text.includes(`"${k}"`));
  const sameSummary = ["Present", "Late", "Half Day", "Leave", "Absent"].every((k) => (r.data?.summary?.[k] || 0) === (a.data?.summary?.[k] || 0));
  const lastDay = Number(addDays(`${addDays(`${month}-28`, 4).slice(0, 7)}-01`, -1).slice(8));
  return {
    pass: r.status === 200 && r.data?.level === "self" && r.data?.days?.length === lastDay && sameSummary &&
      Array.isArray(r.data?.holidays) && Array.isArray(r.data?.announcements) &&
      leaks.length === 0 && others.every((otherId) => !text.includes(otherId)),
    detail: `${msg(r)} days=${r.data?.days?.length}/${lastDay} summary=${JSON.stringify(r.data?.summary)} vs ${JSON.stringify(a.data?.summary)} leaks=${leaks.join(",")}`,
  };
});
await check("Home dashboard", "employee version: needs a signed-in user (401); a bad month is refused (400)", async () => {
  const a = await call("GET", "/dashboard/me", null);
  const b = await call("GET", "/dashboard/me?month=2026-13", emp2.token);
  return { pass: a.status === 401 && b.status === 400, detail: `${a.status} | ${msg(b)}` };
});

// ---------- Day 5 across modules ----------
await check("Day 5 rules", "every new route needs a signed-in user", async () => {
  const paths = ["/task-assignments", "/help-requests", "/reports/me/status", "/reports/summary", "/performance/reviews", "/performance/report", "/dashboard/work"];
  const statuses = [];
  for (const path of paths) statuses.push((await call("GET", path, null)).status);
  return { pass: statuses.every((s) => s === 401), detail: statuses.join(" ") };
});
await check("Day 5 rules", "an employee sees only their own: no team tasks, DAR summary or performance report of others", async () => {
  const tasks = await call("GET", `/task-assignments?employee=${emp2.id}`, outsider.token);
  const dar = await call("GET", `/reports/summary?week=${TODAY}&employee=${emp2.id}`, outsider.token);
  const perfList = await call("GET", "/performance/reviews", outsider.token);
  const perfReport = await call("GET", "/performance/report", outsider.token);
  const others = (perfList.data?.reviews || []).filter((x) => String(x.employee?._id || x.employee) !== outsider.id);
  // The task filter is combined with the scope: nobody else's tasks come back.
  const leaked = (tasks.data?.assignments || []).filter((x) => String(x.assignedTo?._id || x.assignedTo) !== outsider.id);
  return { pass: tasks.status === 200 && leaked.length === 0 && dar.status === 403 && perfList.status === 200 && others.length === 0 && perfReport.status === 403, detail: `${tasks.status}/${leaked.length} ${dar.status} ${perfList.status}/${others.length} ${perfReport.status}` };
});
await check("Day 5 rules", "bell links open the right page: help, DAR, performance", async () => {
  const mine = (await call("GET", "/notifications", emp2.token)).data?.notifications || [];
  const link = (prefix) => mine.some((n) => (n.link || "").startsWith(prefix));
  return { pass: link("/reports?report=") && link("/performance?review="), detail: `dar=${link("/reports?report=")} perf=${link("/performance?review=")}` };
});
await check("Day 5 rules", "earlier records stay readable: my DARs, earlier ratings, my tasks", async () => {
  const [dars, ratings, tasks] = [await call("GET", "/reports/me", emp), await call("GET", "/performance/me", emp), await call("GET", "/task-assignments?view=mine", emp)];
  return { pass: dars.status === 200 && ratings.status === 200 && tasks.status === 200, detail: `${dars.status} ${ratings.status} ${tasks.status}` };
});

// ---------- Day 5 follow-ups ----------
await check("Follow-ups", "a manager sees their report's profile and history, not an outsider's", async () => {
  const [p1, p2, h1, h2] = [
    await call("GET", `/employees/${emp2.id}`, mgr.token),
    await call("GET", `/employees/${outsider.id}`, mgr.token),
    await call("GET", `/employees/${emp2.id}/history`, mgr.token),
    await call("GET", `/employees/${outsider.id}/history`, mgr.token),
  ];
  return { pass: p1.status === 200 && p2.status === 403 && h1.status === 200 && h2.status === 403, detail: `${p1.status} ${p2.status} ${h1.status} ${h2.status}` };
});
await check("Follow-ups", "a manager: the employee list, attendance and leave hold no outsider", async () => {
  const list = await call("GET", "/employees?limit=50", mgr.token);
  const listed = (list.data?.items || []).some((e) => e._id === outsider.id);
  const att = await call("GET", `/attendance?employee=${outsider.id}`, mgr.token);
  const leaves = await call("GET", "/leaves", mgr.token);
  const leaked = (Array.isArray(leaves.data) ? leaves.data : leaves.data?.leaves || []).some((l) => String(l.employee?._id || l.employee) === outsider.id);
  return { pass: list.status === 200 && !listed && att.status === 403 && leaves.status === 200 && !leaked, detail: `${list.status}/${listed} ${att.status} ${leaves.status}/${leaked}` };
});
await check("Follow-ups", "transfers are organisation-only: a manager is refused, HR lists them", async () => {
  const [m, h] = [await call("GET", "/organization/transfers", mgr.token), await call("GET", "/organization/transfers", hr)];
  return { pass: m.status === 403 && h.status === 200, detail: `${m.status} ${h.status}` };
});
await check("Follow-ups", "the per-line DAR review and reopen endpoints are gone (404)", async () => {
  const fake = "64b000000000000000000001";
  const [a, b] = [await call("PATCH", `/reports/${fake}/tasks/${fake}/review`, mgr.token, { action: "Approved" }), await call("PATCH", `/reports/${fake}/tasks/${fake}/reopen`, hr, {})];
  return { pass: a.status === 404 && b.status === 404, detail: `${a.status} ${b.status}` };
});
await check("Follow-ups", "DAR bell links: the owner's open My reports (tab=mine), the reviewer's the team tab", async () => {
  const own = ((await call("GET", "/notifications", emp2.token)).data?.notifications || []).filter((n) => /^DAR_(APPROVED|REJECTED|REVISION_REQUESTED)$/.test(n.type) && n.createdAt >= STARTED_AT);
  const toReview = ((await call("GET", "/notifications", mgr.token)).data?.notifications || []).filter((n) => /^DAR_(SUBMITTED|RESUBMITTED)$/.test(n.type) && n.createdAt >= STARTED_AT);
  return {
    pass: own.length > 0 && own.every((n) => n.link.endsWith("&tab=mine")) && toReview.length > 0 && toReview.every((n) => n.link.endsWith("&tab=team")),
    detail: `own=${own.length} review=${toReview.length}`,
  };
});
await check("Follow-ups", "a review only its evaluator could complete says it waits for a finaliser", async () => {
  const open = await call("POST", "/performance/reviews", hr, { employeeId: far.id, periodKey: PERIOD });
  const id = open.data?.review?._id;
  const ev = await call("PATCH", `/performance/reviews/${id}/evaluation`, hr, { skipSelf: true, skipNote: "Smoke: finaliser check", ratings: allRatings(3), overallRating: 3, submit: true });
  const got = await call("GET", `/performance/reviews/${id}`, hr);
  const state = got.data?.finalising;
  const done = await call("PATCH", `/performance/reviews/${id}/hr`, hr, { decision: "complete", finalRating: 3 });
  const list = await call("GET", "/performance/reviews?view=finalise", hr);
  await call("PATCH", `/performance/reviews/${id}/cancel`, hr, { reason: "Smoke clean-up" });
  // With another HR user on hrms_dev it isn't waiting; either way the evaluator can't complete it.
  const consistent = state?.needsFinaliser ? /performance\.review\.finalise/.test(state.message) && /performance\.review\.finalise/.test(done.data?.message || "") : state?.needsFinaliser === false;
  return {
    pass: open.status === 201 && ev.status === 200 && got.status === 200 && consistent && done.status === 403 && list.status === 403,
    detail: `needsFinaliser=${state?.needsFinaliser} done=${done.status} list=${list.status}`,
  };
});

// ---------- Role names moved to permissions ----------
await check("Permissions", "login page: a manager is sent to the manager login; /auth/me says where each signs in", async () => {
  const wrong = await call("POST", "/auth/login", null, { email: `mgr.${RUN}@demo.com`, password: NEW_PASSWORD });
  const [m, h, e] = [await call("GET", "/auth/me", mgr.token), await call("GET", "/auth/me", hr), await call("GET", "/auth/me", emp)];
  return {
    pass: wrong.status === 403 && m.data?.user?.loginPath === "/manager-login" && h.data?.user?.loginPath === "/login" && e.data?.user?.loginPath === "/login",
    detail: `${wrong.status} ${m.data?.user?.loginPath} ${h.data?.user?.loginPath} ${e.data?.user?.loginPath}`,
  };
});
await check("Permissions", "manager options: team-level holders only; a manager can't list them", async () => {
  const r = await call("GET", "/employees/manager-options", hr);
  const ids = (r.data?.items || []).map((x) => x._id);
  const asMgr = await call("GET", "/employees/manager-options", mgr.token);
  return { pass: r.status === 200 && ids.includes(mgr.id) && !ids.includes(emp2.id) && asMgr.status === 403, detail: `${r.status} n=${ids.length} mgr=${ids.includes(mgr.id)} emp=${ids.includes(emp2.id)} asMgr=${asMgr.status}` };
});
await check("Permissions", "a plain employee can't be made someone's manager", async () => {
  // Checked when an employee is created (later changes go through transfers).
  const r = await call("POST", "/employees", hr, { email: `notmgr.${RUN}@demo.com`, role: "employee", employeeId: `NOTMGR${RUN}`, department: "Engineering", joiningDate: "2025-01-15", personal: { firstName: "Smoke", lastName: "notmgr" }, company: companyId, manager: emp2.id });
  return { pass: r.status === 400 && /team-level permission/.test(r.data?.message || ""), detail: msg(r) };
});
await check("Permissions", "announcements and policies: everyone reads the published ones; only HR manages", async () => {
  const [ea, ep, eAll, pAll, hAll, hp] = [
    await call("GET", "/announcements/employee", emp),
    await call("GET", "/policies/employee", emp),
    await call("GET", "/announcements", emp),
    await call("GET", "/policies", mgr.token),
    await call("GET", "/announcements", hr),
    await call("GET", "/policies", hr),
  ];
  return { pass: ea.status === 200 && ep.status === 200 && eAll.status === 403 && pAll.status === 403 && hAll.status === 200 && hp.status === 200, detail: [ea, ep, eAll, pAll, hAll, hp].map((x) => x.status).join(" ") };
});

// ====================================================================
// Logging (B7): a request id on every response and in every error body
// ====================================================================
await check("Logging", "every response has an X-Request-Id; error bodies carry it; a well-formed incoming id is kept", async () => {
  const ok = await fetch(`${API}/notifications/preferences`, { headers: { Authorization: `Bearer ${hr}` } });
  const okId = ok.headers.get("x-request-id") || "";
  const missing = await fetch(`${API}/no-such-route-${RUN}`, { headers: { Authorization: `Bearer ${hr}` } });
  const missingBody = await missing.json().catch(() => ({}));
  const denied = await fetch(`${API}/roles`, { headers: { Authorization: `Bearer ${emp}` } });
  const deniedBody = await denied.json().catch(() => ({}));
  const mine = `smoke-${RUN}-abcdef`;
  const echoed = await fetch(`${API}/notifications/preferences`, { headers: { Authorization: `Bearer ${hr}`, "X-Request-Id": mine } });
  const pass =
    /^[\w-]{8,64}$/.test(okId) &&
    missing.status === 404 &&
    missingBody.requestId === missing.headers.get("x-request-id") &&
    denied.status === 403 &&
    deniedBody.requestId === denied.headers.get("x-request-id") &&
    echoed.headers.get("x-request-id") === mine;
  return { pass, detail: `${ok.status} id=${okId.slice(0, 8)}… | 404 body id ${missingBody.requestId ? "yes" : "no"} | 403 body id ${deniedBody.requestId ? "yes" : "no"} | echo ${echoed.headers.get("x-request-id") === mine}` };
});

// ====================================================================
// Access control: roles, user access, audit (docs/ACCESS_CONTROL_PLAN.md)
// ====================================================================
{
  const userIdOf = async (employeeId) => String((await Employee.findById(employeeId).select("user").lean()).user);
  const acc = await createEmployee("acc", "employee");
  const accUser = await userIdOf(acc.id);
  const accEmail = `acc.${RUN}@demo.com`;
  const hrUser = String((await User.findOne({ email: "hr@demo.com" }).select("_id").lean())._id);
  const hr2User = await userIdOf(hr2.id);
  const ROLE_NAME = `Smoke Auditor ${RUN}`;
  let customRole;

  await check("Access", "catalogue: every permission described, grouped by module; employees can't read it", async () => {
    const r = await call("GET", "/access/catalogue", hr);
    const perms = (r.data?.groups || []).flatMap((g) => g.permissions);
    const denied = await call("GET", "/access/catalogue", emp2.token);
    return {
      pass: r.status === 200 && perms.length > 80 && perms.every((p) => p.description) && perms.find((p) => p.code === "salary.read")?.sensitive === true && denied.status === 403,
      detail: `${r.status} ${perms.length} permissions | employee ${denied.status}`,
    };
  });

  await check("Roles", "system roles listed and read-only (copy to customise)", async () => {
    const list = await call("GET", "/roles", hr);
    const hrRow = (list.data?.roles || []).find((x) => x.code === "hr");
    const edit = await call("PUT", `/roles/${hrRow?._id}`, hr, { name: "People team" });
    return { pass: list.status === 200 && hrRow?.isSystem === true && hrRow.users >= 1 && edit.status === 403 && /system role/.test(edit.data?.message), detail: `${list.status} | ${msg(edit)}` };
  });

  await check("Roles", "create a custom role; a system code or a permission you don't hold is refused", async () => {
    const reserved = await call("POST", "/roles", hr, { name: `Smoke HR ${RUN}`, code: "hr", permissions: [] });
    const notHeld = await call("POST", "/roles", hr, { name: `Smoke Payroll ${RUN}`, permissions: ["payroll.manage"] });
    const r = await call("POST", "/roles", hr, { name: ROLE_NAME, description: "Read-only checks", permissions: ["employee.read", "attendance.org.read"] });
    customRole = r.data?.role;
    return {
      pass: reserved.status === 409 && notHeld.status === 403 && /payroll\.manage/.test(notHeld.data?.message) && r.status === 201 && customRole.isSystem === false && customRole.permissions.length === 2,
      detail: `${reserved.status} | ${msg(notHeld)} | ${msg(r)}`,
    };
  });

  await check("Roles", "copy the Employee role into a custom one with the same permissions; edit the custom role", async () => {
    const roles = (await call("GET", "/roles", hr)).data?.roles || [];
    const employeeRole = roles.find((x) => x.code === "employee");
    const copy = await call("POST", `/roles/${employeeRole?._id}/copy`, hr, { name: `Smoke Employee copy ${RUN}` });
    const edit = await call("PUT", `/roles/${customRole?._id}`, hr, { permissions: [...customRole.permissions, "leave.org.read"] });
    return {
      pass: copy.status === 201 && [...copy.data.role.permissions].sort().join() === [...employeeRole.permissions].sort().join() && edit.status === 200 && edit.data.role.permissions.includes("leave.org.read"),
      detail: `${msg(copy)} | ${msg(edit)}`,
    };
  });

  await check("User access", "the account-type role is fixed; giving a role adds its permissions with their source", async () => {
    const before = await call("GET", `/access/users/${accUser}`, hr);
    const give = await call("POST", `/access/users/${accUser}/changes`, hr, { action: "role_assigned", roleId: customRole?._id });
    const after = await call("GET", `/access/users/${accUser}`, hr);
    const row = (after.data?.permissions || []).find((p) => p.code === "attendance.org.read");
    return {
      pass: before.data?.roles?.find((x) => x.code === "employee")?.fixed === true && give.status === 200 && give.data.gained.includes("attendance.org.read") && row?.effective && row.sources.includes(`role:${customRole.code}`),
      detail: `${msg(give)} sources=${row?.sources}`,
    };
  });

  await check("User access", "a direct grant works on the next request (role.read opens /roles); a denial wins", async () => {
    const before = await call("GET", "/roles", acc.token);
    const grant = await call("POST", `/access/users/${accUser}/changes`, hr, { action: "permission_granted", permission: "role.read" });
    const after = await call("GET", "/roles", acc.token);
    const deny = await call("POST", `/access/users/${accUser}/changes`, hr, { action: "permission_denied", permission: "role.read" });
    const denied = await call("GET", "/roles", acc.token);
    await call("POST", `/access/users/${accUser}/changes`, hr, { action: "denial_removed", permission: "role.read" });
    await call("POST", `/access/users/${accUser}/changes`, hr, { action: "grant_removed", permission: "role.read" });
    return { pass: before.status === 403 && grant.status === 200 && after.status === 200 && deny.status === 200 && denied.status === 403, detail: `${before.status} ${grant.status} ${after.status} ${deny.status} ${denied.status}` };
  });

  await check("User access", "nobody changes their own access, or gives what they don't hold", async () => {
    const self = await call("POST", `/access/users/${hrUser}/changes`, hr, { action: "permission_granted", permission: "leave.org.read" });
    const notHeld = await call("POST", `/access/users/${accUser}/changes`, hr, { action: "permission_granted", permission: "salary.read", reason: "Should be refused" });
    const asEmployee = await call("POST", `/access/users/${accUser}/changes`, emp2.token, { action: "permission_granted", permission: "leave.apply" });
    return { pass: self.status === 403 && notHeld.status === 403 && asEmployee.status === 403, detail: `${msg(self)} | ${msg(notHeld)} | ${asEmployee.status}` };
  });

  // Fixture: the second HR user holds salary.read (what grantPermission.js
  // would give), so they may pass it on.
  const salaryRead = await User.db.model("Permission").findOne({ code: "salary.read" }).select("_id").lean();
  await User.updateOne({ _id: hr2User }, { $addToSet: { directPermissions: salaryRead._id } });

  await check("User access", "a sensitive grant needs a reason and tells the other access managers", async () => {
    const noReason = await call("POST", `/access/users/${accUser}/changes`, hr2.token, { action: "permission_granted", permission: "salary.read" });
    const ok = await call("POST", `/access/users/${accUser}/changes`, hr2.token, { action: "permission_granted", permission: "salary.read", reason: "Smoke: payroll cover" });
    let bell = [];
    for (let i = 0; i < 10 && !bell.length; i += 1) {
      bell = ((await call("GET", "/notifications", hr)).data?.notifications || []).filter((n) => n.type === "ACCESS_SENSITIVE_CHANGE" && String(n.message).includes(accEmail));
      if (!bell.length) await new Promise((resolve) => setTimeout(resolve, 300));
    }
    const removeNoReason = await call("POST", `/access/users/${accUser}/changes`, hr2.token, { action: "grant_removed", permission: "salary.read" });
    const remove = await call("POST", `/access/users/${accUser}/changes`, hr2.token, { action: "grant_removed", permission: "salary.read", reason: "Smoke: cover ended" });
    return {
      pass: noReason.status === 400 && ok.status === 200 && bell.length === 1 && bell[0].link === "/access/audit" && /payroll cover/.test(bell[0].message) && removeNoReason.status === 400 && remove.status === 200,
      detail: `${noReason.status} ${ok.status} bell=${bell.length} ${removeNoReason.status} ${remove.status}`,
    };
  });
  await User.updateOne({ _id: hr2User }, { $pull: { directPermissions: salaryRead._id } });

  await check("Roles", "deactivating asks for the number of users who lose it, then switches it off", async () => {
    const blind = await call("POST", `/roles/${customRole?._id}/deactivate`, hr, {});
    const impact = await call("GET", `/roles/${customRole?._id}/impact`, hr);
    const off = await call("POST", `/roles/${customRole?._id}/deactivate`, hr, { confirmUsers: impact.data?.users });
    const view = await call("GET", `/access/users/${accUser}`, hr);
    const gone = (view.data?.permissions || []).find((p) => p.code === "attendance.org.read");
    return {
      pass: blind.status === 409 && blind.data?.fields?.confirmUsers === "1" && impact.data?.users === 1 && off.status === 200 && off.data.role.isActive === false && !gone?.effective,
      detail: `${msg(blind)} | impact=${impact.data?.users} | ${msg(off)}`,
    };
  });

  await check("Access audit", "role and user changes recorded with who, before and after; filters; CSV; read-only", async () => {
    const roleLog = await call("GET", `/access/audit?role=${customRole?.code}&kind=role`, hr);
    const userLog = await call("GET", `/access/audit?user=${accUser}`, hr);
    const actions = (roleLog.data?.items || []).map((x) => x.action);
    const userActions = (userLog.data?.items || []).map((x) => x.action);
    const sensitive = (userLog.data?.items || []).find((x) => x.action === "permission_granted" && x.permission === "salary.read");
    const csvRes = await fetch(`${API}/access/audit?format=csv&user=${accUser}`, { headers: { Authorization: `Bearer ${hr}` } });
    const csv = { status: csvRes.status, type: csvRes.headers.get("content-type") || "", text: await csvRes.text() };
    const asEmployee = await call("GET", "/access/audit", emp2.token);
    const del = await call("DELETE", `/access/audit/${sensitive?._id}`, hr);
    return {
      pass:
        ["created", "updated", "deactivated"].every((a) => actions.includes(a)) &&
        ["role_assigned", "permission_granted", "permission_denied", "denial_removed", "grant_removed"].every((a) => userActions.includes(a)) &&
        sensitive?.sensitive === true &&
        sensitive.reason === "Smoke: payroll cover" &&
        sensitive.actor.email === `hrtwo.${RUN}@demo.com` &&
        sensitive.before.directPermissions.includes("salary.read") === false &&
        csv.status === 200 &&
        csv.type.includes("text/csv") &&
        csv.text.includes("Smoke: payroll cover") &&
        asEmployee.status === 403 &&
        del.status === 404,
      detail: `role ${actions.join(",")} | user ${userActions.length} | csv ${csv.status} | emp ${asEmployee.status} | delete ${del.status}`.slice(0, 160),
    };
  });
}

// ====================================================================
// Day 6 Part 1: policies, announcements, notifications
// ====================================================================

// The notification of `type` whose link mentions `id`, waiting briefly for
// ones sent after the response (publishing notifies in the background).
const inboxHas = async (token, type, id, { tries = 10 } = {}) => {
  for (let i = 0; i < tries; i += 1) {
    const list = (await call("GET", "/notifications", token)).data?.notifications || [];
    const found = list.filter((n) => n.type === type && String(n.link || "").includes(String(id)));
    if (found.length) return found;
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  return [];
};
// Raw response (CSV, PDF).
const rawGet = async (path, token) => {
  const res = await fetch(API + path, { headers: { Authorization: `Bearer ${token}` } });
  return { status: res.status, type: res.headers.get("content-type") || "", text: await res.text() };
};
const pdfUpload = async (method, path, token, fields, name, content) => {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.append(key, typeof value === "string" ? value : JSON.stringify(value));
  if (content !== undefined) form.append("document", new Blob([content], { type: "application/pdf" }), name);
  const res = await fetch(API + path, { method, headers: { Authorization: `Bearer ${token}` }, body: form });
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* empty body */
  }
  return { status: res.status, data };
};
// The run's people are in companyId / Engineering; whether the seeded
// employee is too decides what they should see.
const AUDIENCE = { companies: [companyId], departments: ["Engineering"] };
const seededInAudience = String(seededEmp?.company || "") === String(companyId) && String(seededEmp?.department || "").toLowerCase() === "engineering";
const sees = (r, id) => (r.data?.policies || r.data?.announcements || []).find((x) => x._id === id);

// ---------- Policies ----------
let policyId;
await check("Policies", "a legacy category can't be used for a new policy; a fake PDF is refused", async () => {
  const legacy = await call("POST", "/policies", hr, { title: `Old ${RUN}`, content: "x", category: "HR Policies" });
  const fake = await pdfUpload("POST", "/policies", hr, { title: `Fake ${RUN}`, category: "Other" }, "fake.pdf", "not a pdf at all");
  return { pass: legacy.status === 400 && fake.status === 400 && /valid PDF/.test(fake.data?.message || ""), detail: `${msg(legacy)} | ${msg(fake)}` };
});
await check("Policies", "HR creates a WFH draft with a PDF for one company and department; employees don't see drafts", async () => {
  const r = await pdfUpload("POST", "/policies", hr, { title: `WFH ${RUN}`, category: "WFH", content: "Two days a week.", audience: AUDIENCE }, "wfh.pdf", "%PDF-1.4\n%smoke\n");
  policyId = r.data?.policy?._id;
  const list = await call("GET", "/policies/employee", emp2.token);
  return { pass: r.status === 201 && r.data.policy.status === "Draft" && !sees(list, policyId), detail: msg(r) };
});
await check("Policies", "publishing makes version 1; the audience sees it to acknowledge, others per audience", async () => {
  const r = await call("POST", `/policies/${policyId}/publish`, hr, { changeNote: "Launch" });
  const [mine, seeded] = [await call("GET", "/policies/employee", emp2.token), await call("GET", "/policies/employee", emp)];
  const p = sees(mine, policyId);
  return {
    pass: r.status === 200 && r.data.policy.version === 1 && p?.needsAcknowledgement === true && Boolean(sees(seeded, policyId)) === seededInAudience,
    detail: `${msg(r)} v=${r.data?.policy?.version} need=${p?.needsAcknowledgement} seeded=${Boolean(sees(seeded, policyId))}/${seededInAudience}`,
  };
});
await check("Policies", "the audience is notified (bell) of the new policy", async () => {
  const found = await inboxHas(emp2.token, "POLICY_PUBLISHED", policyId);
  return { pass: found.length === 1, detail: `found ${found.length}` };
});
await check("Policies", "the employee opens the PDF of a policy meant for them", async () => {
  const r = await rawGet(`/policies/${policyId}/document`, emp2.token);
  return { pass: r.status === 200 && r.type.includes("application/pdf") && r.text.startsWith("%PDF-"), detail: `${r.status} ${r.type}` };
});
await check("Policies", "acknowledge once per version (again: 200, not a second record)", async () => {
  const first = await call("POST", `/policies/${policyId}/acknowledge`, emp2.token);
  const again = await call("POST", `/policies/${policyId}/acknowledge`, emp2.token);
  const list = sees(await call("GET", "/policies/employee", emp2.token), policyId);
  return { pass: first.status === 201 && again.status === 200 && again.data.created === false && list?.needsAcknowledgement === false, detail: `${msg(first)} | ${msg(again)}` };
});
await check("Policies", "report: who has / hasn't acknowledged, with CSV", async () => {
  const r = await call("GET", `/policies/${policyId}/acknowledgements`, hr);
  const row = (id) => (r.data?.rows || []).find((x) => String(x.employeeId) === String(id));
  const csv = await rawGet(`/policies/${policyId}/acknowledgements?format=csv`, hr);
  const asEmp = await call("GET", `/policies/${policyId}/acknowledgements`, emp2.token);
  return {
    pass: r.status === 200 && row(emp2.id)?.acknowledged === true && row(mgr.id)?.acknowledged === false && csv.status === 200 && csv.type.includes("text/csv") && csv.text.includes("Acknowledged on") && asEmp.status === 403,
    detail: `${r.status} total=${r.data?.total} ack=${r.data?.acknowledged} csv=${csv.status} emp=${asEmp.status}`,
  };
});
await check("Policies", "a published policy's text changes only by a new version", async () => {
  const r = await call("PUT", `/policies/${policyId}`, hr, { content: "Three days a week." });
  const title = await call("PUT", `/policies/${policyId}`, hr, { description: "Edited in place" });
  return { pass: r.status === 409 && title.status === 200, detail: `${msg(r)} | ${msg(title)}` };
});
await check("Policies", "a new version needs acknowledging again; version 1's report keeps the first acknowledgement", async () => {
  const r = await call("POST", `/policies/${policyId}/versions`, hr, { changeNote: "Three days", content: "Three days a week." });
  const p = sees(await call("GET", "/policies/employee", emp2.token), policyId);
  const [v2, v1] = [await call("GET", `/policies/${policyId}/acknowledgements`, hr), await call("GET", `/policies/${policyId}/acknowledgements?version=1`, hr)];
  const ack = (rep) => (rep.data?.rows || []).find((x) => String(x.employeeId) === String(emp2.id))?.acknowledged;
  const notified = await inboxHas(emp2.token, "POLICY_NEW_VERSION", policyId);
  return {
    pass: r.status === 201 && r.data.policy.version === 2 && p?.needsAcknowledgement === true && ack(v2) === false && ack(v1) === true && notified.length === 1,
    detail: `${msg(r)} need=${p?.needsAcknowledgement} v2=${ack(v2)} v1=${ack(v1)} bell=${notified.length}`,
  };
});
await check("Policies", "archived: gone for employees, read-only, history recorded", async () => {
  const r = await call("PATCH", `/policies/${policyId}/archive`, hr, { reason: "Smoke" });
  const list = await call("GET", "/policies/employee", emp2.token);
  const edit = await call("PUT", `/policies/${policyId}`, hr, { title: "x" });
  const one = await call("GET", `/policies/${policyId}`, hr);
  const actions = (one.data?.policy?.history || []).map((h) => h.action);
  const want = ["created", "published", "edited", "new_version", "archived"];
  return { pass: r.status === 200 && !sees(list, policyId) && edit.status === 409 && want.every((a) => actions.includes(a)), detail: `${msg(r)} edit=${edit.status} ${actions.join(",")}` };
});

// ---------- Announcements ----------
let annId;
await check("Announcements", "a Department announcement must name a department; expiry must be ahead", async () => {
  const r = await call("POST", "/announcements", hr, { title: `Dept ${RUN}`, description: "x", type: "Department" });
  const past = await call("POST", "/announcements", hr, { title: `Past ${RUN}`, description: "x", status: "Published", expiresAt: addDays(TODAY, -1) });
  return { pass: r.status === 400 && /at least one department/.test(r.data?.message || "") && past.status === 400, detail: `${msg(r)} | ${msg(past)}` };
});
await check("Announcements", "an important Department announcement reaches its audience unread, important first", async () => {
  const r = await call("POST", "/announcements", hr, { title: `Townhall ${RUN}`, description: "Friday 4pm", type: "Department", important: true, audience: AUDIENCE, status: "Published" });
  annId = r.data?.announcement?._id;
  const [mine, seeded] = [await call("GET", "/announcements/employee", emp2.token), await call("GET", "/announcements/employee", emp)];
  const a = sees(mine, annId);
  const firstImportant = (mine.data?.announcements || [])[0]?.important === true;
  return {
    pass: r.status === 201 && a?.read === false && a?.important === true && firstImportant && mine.data.unreadCount >= 1 && Boolean(sees(seeded, annId)) === seededInAudience,
    detail: `${msg(r)} read=${a?.read} unread=${mine.data?.unreadCount} seeded=${Boolean(sees(seeded, annId))}/${seededInAudience}`,
  };
});
await check("Announcements", "the audience gets one bell notification (important)", async () => {
  const found = await inboxHas(emp2.token, "ANNOUNCEMENT_IMPORTANT", annId);
  return { pass: found.length === 1, detail: `found ${found.length}` };
});
await check("Announcements", "marking read; HR sees who has and hasn't read it (CSV)", async () => {
  const read = await call("POST", `/announcements/${annId}/read`, emp2.token);
  const again = await call("POST", `/announcements/${annId}/read`, emp2.token);
  const a = sees(await call("GET", "/announcements/employee", emp2.token), annId);
  const rep = await call("GET", `/announcements/${annId}/reads`, hr);
  const row = (id) => (rep.data?.rows || []).find((x) => String(x.employeeId) === String(id));
  const csv = await rawGet(`/announcements/${annId}/reads?format=csv`, hr);
  return {
    pass: read.status === 201 && again.status === 200 && a?.read === true && row(emp2.id)?.read === true && row(mgr.id)?.read === false && csv.status === 200 && csv.text.includes("Read on"),
    detail: `${read.status}/${again.status} read=${a?.read} report=${rep.status} ${rep.data?.read}/${rep.data?.total} csv=${csv.status}`,
  };
});
let scheduledId;
await check("Announcements", "scheduled for tomorrow: HR sees Scheduled; employees don't see it yet", async () => {
  const r = await call("POST", "/announcements", hr, { title: `Later ${RUN}`, description: "Soon", important: true, audience: AUDIENCE, status: "Published", publishAt: addDays(TODAY, 1) });
  scheduledId = r.data?.announcement?._id;
  const hrList = (await call("GET", "/announcements", hr)).data?.announcements || [];
  const mine = await call("GET", "/announcements/employee", emp2.token);
  const read = await call("POST", `/announcements/${scheduledId}/read`, emp2.token);
  return { pass: r.status === 201 && hrList.find((x) => x._id === scheduledId)?.state === "Scheduled" && !sees(mine, scheduledId) && read.status === 404, detail: `${msg(r)} read=${read.status}` };
});
await check("Announcements", "drafts and archived ones are HR-only", async () => {
  const draft = await call("POST", "/announcements", hr, { title: `Draft ${RUN}`, description: "x", audience: AUDIENCE });
  const one = await call("GET", `/announcements/${draft.data?.announcement?._id}`, emp2.token);
  const arch = await call("PATCH", `/announcements/${annId}/archive`, hr, { reason: "Smoke" });
  const mine = await call("GET", "/announcements/employee", emp2.token);
  const hist = (await call("GET", `/announcements/${annId}`, hr)).data?.announcement?.history || [];
  return {
    pass: draft.status === 201 && one.status === 404 && arch.status === 200 && !sees(mine, annId) && hist.map((h) => h.action).join(",") === "created,published,archived",
    detail: `${one.status} ${arch.status} ${hist.map((h) => h.action).join(",")}`,
  };
});

// ---------- Notification preferences ----------
await check("Notifications", "preferences: email per category; payslip email can't be switched off", async () => {
  const get = await call("GET", "/notifications/preferences", emp2.token);
  const payslip = (get.data?.preferences || get.data?.categories || []).find?.((c) => c.key === "payslip");
  const locked = await call("PUT", "/notifications/preferences", emp2.token, { categories: { payslip: { email: false } } });
  const tasks = await call("PUT", "/notifications/preferences", emp2.token, { categories: { tasks: { email: false } } });
  const after = await call("GET", "/notifications/preferences", emp2.token);
  const t = (after.data?.preferences || after.data?.categories || []).find?.((c) => c.key === "tasks");
  return {
    pass: get.status === 200 && payslip?.emailLocked === true && locked.status === 400 && tasks.status === 200 && t?.email === false && t?.inApp === true,
    detail: `${get.status} locked=${payslip?.emailLocked} ${msg(locked)} tasks=${tasks.status} email=${t?.email}`,
  };
});

// ---------- Reminder jobs (not scheduled; run by hand) ----------
await check("Reminders", "only holders of notification.jobs.run can see or run jobs; reminder jobs are by hand, daily jobs automatic (off on this dev server)", async () => {
  const [asEmp, asMgr, list] = [await call("GET", "/notifications/jobs", emp2.token), await call("POST", "/notifications/jobs/dar-reminders/run", mgr.token), await call("GET", "/notifications/jobs", hr)];
  const jobs = list.data?.jobs || [];
  const auto = (k) => jobs.find((j) => j.key === k)?.automatic;
  return {
    pass:
      asEmp.status === 403 &&
      asMgr.status === 403 &&
      list.status === 200 &&
      ["dar-reminders", "task-deadlines", "policy-acks", "announcements-due"].every((k) => auto(k) === false) &&
      ["leave-credits", "missed-punch", "expiry-reminders"].every((k) => auto(k) === true) &&
      list.data.automatic === false,
    detail: `${asEmp.status} ${asMgr.status} ${list.status} ${jobs.map((j) => `${j.key}:${j.automatic}`).join(",")} serverAuto=${list.data?.automatic}`,
  };
});
// Fixture: a policy published 3 days ago (past the 2-day grace).
let oldPolicyId;
{
  const r = await call("POST", "/policies", hr, { title: `Conduct ${RUN}`, category: "Code of Conduct", content: "Be kind.", audience: AUDIENCE, status: "Published" });
  oldPolicyId = r.data?.policy?._id;
  const threeDaysAgo = new Date(Date.now() - 3 * 86400000);
  await Policy.updateOne({ _id: oldPolicyId }, { $set: { publishedAt: threeDaysAgo, "versions.0.publishedAt": threeDaysAgo } });
}
await check("Reminders", "policy-acks: reminds the audience once; running again sends nothing new", async () => {
  const first = await call("POST", "/notifications/jobs/policy-acks/run", hr);
  const second = await call("POST", "/notifications/jobs/policy-acks/run", hr);
  const mine = await inboxHas(emp2.token, "POLICY_ACK_REMINDER", oldPolicyId, { tries: 1 });
  return { pass: first.status === 200 && first.data.result.sent >= 1 && second.status === 200 && second.data.result.sent === 0 && mine.length === 1, detail: `sent ${first.data?.result?.sent}/${second.data?.result?.sent} emp2=${mine.length}` };
});
await check("Reminders", "announcements-due: a scheduled important announcement is announced once when live", async () => {
  await Announcement.updateOne({ _id: scheduledId }, { $set: { publishAt: new Date(Date.now() - 60000) } });
  const first = await call("POST", "/notifications/jobs/announcements-due/run", hr);
  const second = await call("POST", "/notifications/jobs/announcements-due/run", hr);
  const mine = await inboxHas(emp2.token, "ANNOUNCEMENT_IMPORTANT", scheduledId, { tries: 1 });
  return { pass: first.status === 200 && first.data.result.sent >= 1 && second.data?.result?.sent === 0 && mine.length === 1, detail: `sent ${first.data?.result?.sent}/${second.data?.result?.sent} emp2=${mine.length}` };
});
await check("Reminders", "dar-reminders and task-deadlines run, and a second run sends nothing new", async () => {
  const out = [];
  for (const job of ["dar-reminders", "task-deadlines"]) {
    const a = await call("POST", `/notifications/jobs/${job}/run`, hr);
    const b = await call("POST", `/notifications/jobs/${job}/run`, hr);
    out.push({ job, ok: a.status === 200 && b.status === 200 && b.data.result.sent === 0, detail: `${job} ${a.status}:${a.data?.result?.sent} ${b.status}:${b.data?.result?.sent}` });
  }
  return { pass: out.every((o) => o.ok), detail: out.map((o) => o.detail).join(" | ") };
});
await check("Reminders", "each run is recorded with who ran it", async () => {
  const list = await call("GET", "/notifications/jobs", hr);
  const last = (list.data?.jobs || []).find((j) => j.key === "policy-acks")?.lastRuns?.[0];
  return { pass: last?.status === "done" && last?.trigger === "manual" && Boolean(last?.by) && /reminder\(s\) sent/.test(last?.summary || ""), detail: `${last?.status} ${last?.trigger} by ${last?.by}: ${last?.summary}` };
});

// ---------- Daily jobs: Run now, and the lock per job and day ----------
await check("Daily jobs", "Run now: leave credits, missed check-outs and expiry reminders each run and say what they did", async () => {
  const out = [];
  for (const job of ["leave-credits", "missed-punch", "expiry-reminders"]) {
    const r = await call("POST", `/notifications/jobs/${job}/run`, hr);
    out.push({ ok: r.status === 200 && r.data?.status === "done" && typeof r.data?.summary === "string", detail: `${job} ${r.status} ${r.data?.status}: ${r.data?.message}` });
  }
  return { pass: out.every((o) => o.ok), detail: out.map((o) => o.detail).join(" | ") };
});
await check("Daily jobs", "leave credits again: nothing new is credited (each credit once)", async () => {
  const r = await call("POST", "/notifications/jobs/leave-credits/run", hr);
  return { pass: r.status === 200 && r.data?.status === "done" && r.data.result?.elCredits === 0 && r.data.result?.compOffCredits === 0 && !r.data.result?.elSkipped, detail: `${r.status} ${r.data?.message}` };
});
await check("Daily jobs", "the day's lock: a running job answers 409; a lock past its time is taken over; the day is then done", async () => {
  const day = todayStr();
  await JobLock.init();
  await JobLock.updateOne({ job: "missed-punch", day }, { $set: { state: "running", trigger: "auto", lockedAt: new Date(), expiresAt: new Date(Date.now() + 10 * 60000) } }, { upsert: true });
  const busy = await call("POST", "/notifications/jobs/missed-punch/run", hr);
  await JobLock.updateOne({ job: "missed-punch", day }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
  const taken = await call("POST", "/notifications/jobs/missed-punch/run", hr);
  const page = await call("GET", "/notifications/jobs", hr);
  const job = (page.data?.jobs || []).find((j) => j.key === "missed-punch");
  return {
    pass: busy.status === 409 && /running now/.test(busy.data?.message || "") && taken.status === 200 && taken.data?.status === "done" && job?.today === "done" && job.lastRuns?.[0]?.trigger === "manual",
    detail: `${busy.status} ${busy.data?.message} / ${taken.status} ${taken.data?.status} / today=${job?.today}`,
  };
});
await check("Daily jobs", "two Run now at once: never two runs of the same job at the same time", async () => {
  const before = (await call("GET", "/notifications/jobs", hr)).data?.jobs?.find((j) => j.key === "expiry-reminders")?.lastRuns?.[0]?._id;
  const [a, b] = await Promise.all([call("POST", "/notifications/jobs/expiry-reminders/run", hr), call("POST", "/notifications/jobs/expiry-reminders/run", hr)]);
  const statuses = [a.status, b.status].sort();
  return { pass: (statuses[0] === 200 && statuses[1] === 409) || (statuses[0] === 200 && statuses[1] === 200), detail: `${statuses.join("/")} (409 when they overlap) before=${Boolean(before)}` };
});

// ====================================================================
// Day 6 Part 2: payroll
// ====================================================================
// A payroll company of its own: a preparer (payroll.manage, payroll.approve,
// salary.manage, salary.read) and an approver (payroll.approve, salary.read),
// both fresh users of this run (these permissions are nobody's by default,
// so hrms_dev's roles are left alone), and two payees in a Karnataka
// location. The run is for last month.
const monthShift = (month, delta) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7);
};
const PM = monthShift(TODAY.slice(0, 7), -1);
const R = (rupees) => Math.round(rupees * 100);
const PM_DAYS = (() => {
  const [y, m] = PM.split("-").map(Number);
  return Array.from({ length: new Date(Date.UTC(y, m, 0)).getUTCDate() }, (_, i) => `${PM}-${String(i + 1).padStart(2, "0")}`);
})();

let payCo;
await check("Payroll setup", "a payroll company", async () => {
  const r = await call("POST", "/organization/companies", hr, { name: `Payroll ${RUN} Pvt Ltd`, entityType: "private_limited", workingDays: [1, 2, 3, 4, 5, 6] });
  payCo = r.data?.company?._id;
  return expect(r, 201);
});
const payLoc = await (async () => {
  const r = await call("POST", "/organization/locations", hr, { company: payCo, name: `Pay Site ${RUN}`, code: `PS${RUN}`.toUpperCase(), type: "Branch Office" });
  return r.data?._id || r.data?.location?._id || r.data?.data?._id || null;
})();
await Location.updateOne({ _id: payLoc }, { $set: { "address.state": "Karnataka" } });
const createIn = async (key, { company = payCo, joiningDate = "2025-01-15" } = {}) => {
  const r = await call("POST", "/employees", hr, {
    email: `${key}.${RUN}@demo.com`,
    role: "employee",
    employeeId: `${key.toUpperCase()}${RUN}`,
    department: "Finance",
    joiningDate,
    personal: { firstName: "Smoke", lastName: key },
    company,
  });
  if (r.status !== 201) throw new Error(`create ${key}: ${msg(r)}`);
  const set = await call("POST", `/auth/invite/${r.data.invite?.token}`, null, { password: NEW_PASSWORD });
  if (set.status !== 200) throw new Error(`invite ${key}: ${msg(set)}`);
  return { id: r.data.employee._id, code: r.data.employee.employeeId, token: await login(`${key}.${RUN}@demo.com`, false, NEW_PASSWORD) };
};
const prep = await createIn("payprep");
const appr = await createIn("payappr");
const payA = await createIn("paya");
const payB = await createIn("payb");
const grant = async (person, codes) => {
  const ids = (await Permission.find({ code: { $in: codes } }).select("_id").lean()).map((x) => x._id);
  if (ids.length !== codes.length) throw new Error(`permissions missing on ${DEV_DB}; run npm run init:permissions`);
  const user = (await Employee.findById(person.id).select("user").lean()).user;
  await User.updateOne({ _id: user }, { $addToSet: { directPermissions: { $each: ids } } });
};
await grant(prep, ["payroll.manage", "payroll.approve", "salary.manage", "salary.read"]);
await grant(appr, ["payroll.approve", "salary.read"]);
// The payroll checks' amounts assume statutory mode with calendar-day
// proration, half-up to the rupee, pay day 1, and absences deducted (B's
// missed day, and the carry-over for it): set them explicitly.
await check("Reset", "payroll settings of the test company: statutory, defaults, absences deducted", async () => {
  const r = await call("PUT", `/payroll/settings/${payCo}`, prep.token, { mode: "statutory", deductAbsences: true, prorationBasis: "calendar", rounding: { mode: "half_up", step: 100 }, paymentDay: 1 });
  const s = r.data?.settings || {};
  return { pass: r.status === 200 && s.mode === "statutory" && s.deductAbsences === true && s.prorationBasis === "calendar" && s.rounding?.mode === "half_up" && s.rounding?.step === 100 && s.paymentDay === 1, detail: `${msg(r)} ${JSON.stringify(s)}` };
});
// Payees: the Karnataka site; A is in PF and has a bank account, B has neither.
await Employee.updateMany({ _id: { $in: [payA.id, payB.id] } }, { $set: { locationId: payLoc } });
await Employee.updateOne(
  { _id: payA.id },
  { $set: { "statutory.pfApplicable": true, "statutory.uan": "100200300400", "bank.accountHolderName": "Smoke Paya", "bank.bankName": "HDFC Bank", "bank.ifscCode": "HDFC0000001", "bank.accountNumber": encrypt("50100012344321") } }
);
// Last month's attendance: A present every day; B misses one weekday that
// isn't a holiday anywhere (1 day of LOP).
const holidayDates = new Set((await Holiday.find({ date: { $gte: PM_DAYS[0], $lte: PM_DAYS.at(-1) } }).select("date").lean()).map((h) => h.date));
const MISSED = PM_DAYS.find((d) => {
  const weekday = new Date(`${d}T00:00:00Z`).getUTCDay();
  return weekday >= 1 && weekday <= 5 && !holidayDates.has(d);
});
const present = (employee, date) => ({ employee, date, checkInAt: at(date, "09:30"), checkOutAt: at(date, "18:30"), totalMinutes: 540, workingMinutes: 540, status: "Present" });
await Attendance.insertMany([...PM_DAYS.map((d) => present(payA.id, d)), ...PM_DAYS.filter((d) => d !== MISSED).map((d) => present(payB.id, d))]);
record("Payroll setup", `preparer, approver, two payees; ${PM} attendance (B absent ${MISSED})`, Boolean(payCo && payLoc && MISSED), `run ${RUN}`);

await check("Payroll access", "managers and employees can't open payroll, salaries or someone's payslip", async () => {
  const out = [await call("GET", "/payroll/runs", mgr.token), await call("GET", `/payroll/assignments?companyId=${payCo}`, mgr.token), await call("GET", "/payroll/statutory", emp2.token), await call("GET", "/payroll/companies", emp2.token)];
  return { pass: out.every((r) => r.status === 403), detail: out.map((r) => r.status).join(" ") };
});

// ---------- Statutory rules ----------
await check("Statutory", "a new rule starts Not verified; whoever changed it can't verify it; someone else can", async () => {
  const kar = ((await call("GET", "/payroll/statutory?kind=PT&state=Karnataka", prep.token)).data?.rules || [])[0];
  const r = await call("POST", "/payroll/statutory", prep.token, { kind: "PT", state: `Smokeland ${RUN}`, effectiveFrom: "2025-04-01", source: "Smoke test fixture", params: kar?.params });
  const rule = r.data?.rule;
  const self = await call("POST", `/payroll/statutory/${rule?._id}/verify`, prep.token, { version: rule?.version });
  const other = await call("POST", `/payroll/statutory/${rule?._id}/verify`, appr.token, { version: rule?.version });
  return {
    pass: r.status === 201 && rule.status === "not_verified" && self.status === 403 && other.status === 200 && other.data.rule.status === "verified",
    detail: `${msg(r)} | self ${self.status} | other ${msg(other)}`,
  };
});

// ---------- Components, structure, salaries ----------
let templateId;
await check("Salary setup", "the default components exist; a structure needs Basic and one remainder", async () => {
  const comps = await call("GET", `/payroll/components/${payCo}`, prep.token);
  const codes = (comps.data?.components || []).map((c) => c.code);
  const want = ["BASIC", "HRA", "CONVEYANCE", "SPECIAL", "OTHER_ALLOWANCES", "BONUS", "PF", "ESI", "PT", "LWF", "TDS", "LOP", "OTHER_DEDUCTIONS"];
  const bad = await call("POST", `/payroll/templates/${payCo}`, prep.token, { name: `No basic ${RUN}`, lines: [{ code: "HRA", calculation: "fixed", amount: R(1000) }] });
  const r = await call("POST", `/payroll/templates/${payCo}`, prep.token, {
    name: `Standard ${RUN}`,
    lines: [
      { code: "BASIC", calculation: "percent_of_gross", rate: "50" },
      { code: "HRA", calculation: "percent_of_basic", rate: "40" },
      { code: "CONVEYANCE", calculation: "fixed", amount: R(1600) },
      { code: "SPECIAL", calculation: "remainder" },
    ],
  });
  templateId = r.data?.template?._id;
  return { pass: comps.status === 200 && want.every((c) => codes.includes(c)) && bad.status === 400 && r.status === 201, detail: `${codes.length} codes | ${msg(bad)} | ${msg(r)}` };
});
const salaryBody = (person, extra = {}) => ({ employeeId: person.id, templateId, annualCtc: "600000", effectiveFrom: "2025-04-01", reason: "joining", ...extra });
await check("Salaries", "preview: ₹6,00,000 CTC -> gross ₹48,200, employer PF ₹1,800, est. net ₹46,200 (PF ₹1,800, PT ₹200)", async () => {
  const r = await call("POST", "/payroll/assignments/preview", prep.token, salaryBody(payA));
  const b = r.data?.breakdown;
  return {
    pass: r.status === 200 && b.gross === R(48200) && b.estimatedNet === R(46200) && b.employer.find((e) => e.code === "EMPLOYER_PF")?.amount === R(1800),
    detail: `${msg(r)} gross=${b?.gross} net=${b?.estimatedNet}`,
  };
});
await check("Salaries", "nobody sets their own salary", async () => expect(await call("POST", "/payroll/assignments", prep.token, salaryBody(prep)), 403));
await check("Salaries", "assigned to both payees; Employee.annualCtc kept in step; a revision must start later", async () => {
  const a = await call("POST", "/payroll/assignments", prep.token, salaryBody(payA));
  const b = await call("POST", "/payroll/assignments", prep.token, salaryBody(payB, { annualCtc: "480000" }));
  const early = await call("POST", "/payroll/assignments", prep.token, salaryBody(payA, { reason: "revision" }));
  const saved = await Employee.findById(payA.id).select("+annualCtc").lean();
  return { pass: a.status === 201 && b.status === 201 && early.status === 409 && Number(saved.annualCtc) === 600000, detail: `${msg(a)} | ${msg(b)} | ${msg(early)} ctc=${saved?.annualCtc}` };
});
await check("Salaries", "salary isn't in the employee list; the employee sees their own", async () => {
  const list = await call("GET", `/employees?search=${encodeURIComponent(payA.code)}`, hr);
  const rows = list.data?.items || [];
  const row = rows.find((e) => e._id === payA.id);
  const mine = await call("GET", "/payroll/me", payA.token);
  return {
    pass: list.status === 200 && Boolean(row) && row.annualCtc === undefined && row.salary === undefined && mine.status === 200 && mine.data?.assignment?.annualCtc === R(600000),
    detail: `${list.status} row=${Boolean(row)} ctc=${row?.annualCtc} mine=${mine.status} ${mine.data?.assignment?.annualCtc}`,
  };
});

// ---------- The run ----------
let runId;
const runView = async (token = prep.token) => (await call("GET", `/payroll/runs/${runId}`, token)).data;
const entryFor = (view, person) => (view?.entries || []).find((e) => String(e.employee) === String(person.id));
await check("Payroll run", `starting ${PM}; a second run for the month and a future month are refused`, async () => {
  const r = await call("POST", "/payroll/runs", prep.token, { companyId: payCo, month: PM });
  runId = r.data?.run?._id;
  const again = await call("POST", "/payroll/runs", prep.token, { companyId: payCo, month: PM });
  const future = await call("POST", "/payroll/runs", prep.token, { companyId: payCo, month: monthShift(TODAY.slice(0, 7), 1) });
  return { pass: r.status === 201 && again.status === 409 && future.status === 400, detail: `${msg(r)} | ${msg(again)} | ${future.status}` };
});
await check("Payroll run", "calculate: A ₹48,200 gross, ₹46,200 net; B 1 day LOP, ₹38,466 net; staff without a salary left out", async () => {
  const r = await call("POST", `/payroll/runs/${runId}/calculate`, prep.token);
  const view = await runView();
  const [a, b] = [entryFor(view, payA), entryFor(view, payB)];
  const left = (view?.run?.excluded || []).map((x) => String(x.employee));
  return {
    pass: r.status === 200 && a?.gross === R(48200) && a?.net === R(46200) && b?.days?.lop === 1 && b?.net === R(38466) && left.includes(String(prep.id)) && left.includes(String(appr.id)),
    detail: `${msg(r)} A=${a?.gross}/${a?.net} B lop=${b?.days?.lop} net=${b?.net} left=${left.length}`,
  };
});
await check("TDS", "₹500 for A recalculates the payslip (net ₹45,700); the estimate is labelled; nobody sets their own", async () => {
  const set = await call("PUT", `/payroll/tds/${payA.id}`, prep.token, { companyId: payCo, month: PM, amount: "500" });
  const own = await call("PUT", `/payroll/tds/${prep.id}`, prep.token, { companyId: payCo, month: PM, amount: "1" });
  const list = await call("GET", `/payroll/tds?companyId=${payCo}&month=${PM}`, prep.token);
  const rowA = (list.data?.rows || []).find((x) => String(x.employee._id) === String(payA.id));
  const a = entryFor(await runView(), payA);
  return {
    pass: set.status === 200 && own.status === 403 && /^Estimate only/.test(rowA?.estimate?.label || "") && rowA?.tds?.amount === R(500) && a?.net === R(45700),
    detail: `${msg(set)} own=${own.status} net=${a?.net}`,
  };
});
await check("TDS", "a CSV import with one bad line imports nothing", async () => {
  const r = await call("POST", "/payroll/tds/import", prep.token, { companyId: payCo, month: PM, csv: `employeeId,amount\n${payB.code},100\nNOPE${RUN},5` });
  const list = await call("GET", `/payroll/tds?companyId=${payCo}&month=${PM}`, prep.token);
  const rowB = (list.data?.rows || []).find((x) => String(x.employee._id) === String(payB.id));
  return { pass: r.status === 400 && Boolean(r.data?.fields?.["line 3"]) && rowB && rowB.tds === null, detail: `${msg(r)} B tds=${JSON.stringify(rowB?.tds)}` };
});
await check("One-off lines", "a bonus needs a reason; ₹1,000 bonus -> A's net ₹46,700", async () => {
  const a = entryFor(await runView(), payA);
  const url = `/payroll/runs/${runId}/entries/${a?._id}/one-offs`;
  const bad = await call("POST", url, prep.token, { kind: "bonus", amount: "1000", reason: "" });
  const r = await call("POST", url, prep.token, { kind: "bonus", amount: "1000", reason: "Festival bonus" });
  return { pass: bad.status === 400 && r.status === 201 && r.data.entry.result.net === R(46700), detail: `${msg(bad)} | ${msg(r)} net=${r.data?.entry?.result?.net}` };
});
await check("Approval", "the bank list waits for approval; submit; the preparer can't approve, the approver can", async () => {
  const bankEarly = await call("GET", `/payroll/runs/${runId}/reports/bank-transfer`, appr.token);
  const sub = await call("POST", `/payroll/runs/${runId}/submit`, prep.token);
  const self = await call("POST", `/payroll/runs/${runId}/approve`, prep.token);
  const ok = await call("POST", `/payroll/runs/${runId}/approve`, appr.token);
  const warned = (ok.data?.unverified || []).length === 0 || /Warning/.test(ok.data?.message || "");
  return {
    pass: bankEarly.status === 409 && sub.status === 200 && [403, 409].includes(self.status) && ok.status === 200 && ok.data.run.status === "approved" && warned,
    detail: `bank ${bankEarly.status} | ${msg(sub)} | self ${msg(self)} | ${msg(ok)}`.slice(0, 160),
  };
});
await check("Approval", "after approval TDS and one-off lines can't change", async () => {
  const tds = await call("PUT", `/payroll/tds/${payA.id}`, prep.token, { companyId: payCo, month: PM, amount: "600" });
  const a = entryFor(await runView(), payA);
  const line = await call("POST", `/payroll/runs/${runId}/entries/${a?._id}/one-offs`, prep.token, { kind: "bonus", amount: "1", reason: "late" });
  return { pass: tds.status === 409 && line.status === 409, detail: `${msg(tds)} | ${msg(line)}` };
});

// ---------- Reports ----------
await check("Reports", "register and PF CSVs, statutory summary (PT ₹400); not for employees", async () => {
  const reg = await rawGet(`/payroll/runs/${runId}/reports/register?format=csv`, appr.token);
  const pf = await rawGet(`/payroll/runs/${runId}/reports/statutory?format=csv&part=pf`, appr.token);
  const summary = await call("GET", `/payroll/runs/${runId}/reports/statutory`, appr.token);
  const asEmp = await call("GET", `/payroll/runs/${runId}/reports/register`, payA.token);
  return {
    pass: reg.status === 200 && reg.type.includes("text/csv") && reg.text.includes("Net pay") && reg.text.includes(",46700,") && pf.status === 200 && pf.text.includes("100200300400") && summary.data?.summary?.pt?.totals?.amount === R(400) && asEmp.status === 403,
    detail: `${reg.status} ${pf.status} pt=${summary.data?.summary?.pt?.totals?.amount} emp=${asEmp.status}`,
  };
});
await check("Bank transfer", "needs an approved, verified salary account", async () =>
  expect(await call("GET", `/payroll/runs/${runId}/reports/bank-transfer`, appr.token), 409, (d) => /no approved bank account for salary/.test(d?.message || "")));
// Fixture: the company's salary account (approved and verified).
await CompanyBankAccount.create({
  company: payCo,
  serialNo: `S${RUN}`,
  holderName: `Payroll ${RUN} Pvt Ltd`,
  accountNumberEncrypted: encryptSecret("50200099991111"),
  accountNumberLast4: "1111",
  accountNumberHash: hashSecret(`50200099991111${RUN}`),
  ifsc: "HDFC0001234",
  bankName: "HDFC Bank",
  purposes: ["salary"],
  isPrimary: true,
  approvalStatus: "approved",
  verificationStatus: "verified",
});
await check("Bank transfer", "preview shows the last 4 digits only and leaves B out (no account); the CSV has full numbers and is recorded", async () => {
  const p = await call("GET", `/payroll/runs/${runId}/reports/bank-transfer`, appr.token);
  const csv = await rawGet(`/payroll/runs/${runId}/reports/bank-transfer?format=csv`, appr.token);
  const history = ((await runView(appr.token))?.run?.history || []).map((h) => h.action);
  return {
    pass:
      p.status === 200 &&
      p.data.rows.length === 1 &&
      p.data.rows[0].accountLast4 === "4321" &&
      p.data.rows[0].amount === R(46700) &&
      !JSON.stringify(p.data).includes("50100012344321") &&
      p.data.problems.some((x) => x.employeeId === payB.code) &&
      csv.status === 200 &&
      csv.text.includes("50100012344321") &&
      csv.text.includes("50200099991111") &&
      history.includes("bank_list_exported"),
    detail: `${msg(p)} rows=${p.data?.rows?.length} problems=${p.data?.problems?.length} csv=${csv.status} ${history.join(",")}`.slice(0, 160),
  };
});

// ---------- Locking and payslips ----------
let slipId;
await check("Payslips", "nothing for the employee before locking; locking releases one payslip with the PDF", async () => {
  const before = await call("GET", "/payslips/me", payA.token);
  const lock = await call("POST", `/payroll/runs/${runId}/lock`, appr.token);
  const mine = await call("GET", "/payslips/me", payA.token);
  const slip = mine.data?.payslips?.[0];
  slipId = slip?._id;
  const pdf = await rawGet(`/payslips/me/${slipId}/pdf`, payA.token);
  return {
    pass: before.data?.payslips?.length === 0 && lock.status === 200 && mine.data.payslips.length === 1 && slip.net === R(46700) && pdf.status === 200 && pdf.type.includes("application/pdf") && pdf.text.startsWith("%PDF-"),
    detail: `before=${before.data?.payslips?.length} ${msg(lock)} slips=${mine.data?.payslips?.length} pdf=${pdf.status}`,
  };
});
await check("Payslips", "nobody else's: another employee gets 404, an employee without payroll rights 403, the approver 200", async () => {
  const other = await call("GET", `/payslips/me/${slipId}/pdf`, payB.token);
  const anyEmp = await call("GET", `/payroll/payslips/${slipId}/pdf`, emp2.token);
  const anyAppr = await rawGet(`/payroll/payslips/${slipId}/pdf`, appr.token);
  return { pass: other.status === 404 && anyEmp.status === 403 && anyAppr.status === 200, detail: `${other.status} ${anyEmp.status} ${anyAppr.status}` };
});
await check("Payslips", "the employee is notified once, without amounts", async () => {
  const found = await inboxHas(payA.token, "PAYSLIP_AVAILABLE", "/my-payslips");
  return { pass: found.length === 1 && !/₹|\d{2},?\d{3}/.test(found[0].message), detail: `found ${found.length}: ${found[0]?.message}` };
});
await check("Payroll run", "history: created, calculated, submitted, approved, locked; the payroll team is notified", async () => {
  const actions = ((await runView(appr.token))?.run?.history || []).map((h) => h.action);
  const bell = await inboxHas(prep.token, "PAYROLL_PROCESSED", runId);
  return { pass: ["created", "calculated", "submitted", "approved", "locked"].every((a) => actions.includes(a)) && bell.length === 1, detail: `${actions.join(",")} bell=${bell.length}` };
});

// ---------- Carry-over ----------
await check("Carry-over", "HR's manual entry for B's absent day in the locked month is allowed; the locked payslip stays; the next run gets ₹1,334 arrears", async () => {
  const r = await call("POST", "/attendance/manual-entries", hr, { employee: payB.id, date: MISSED, checkIn: "09:30", checkOut: "18:30", reason: "On site; the device missed it" });
  const list = await call("GET", `/payroll/carry-overs?companyId=${payCo}`, prep.token);
  const item = (list.data?.pending || []).find((x) => String(x.employee?._id) === String(payB.id));
  const b = entryFor(await runView(appr.token), payB);
  return {
    pass: r.status === 201 && item?.month === PM && item?.preview?.amount === R(1334) && /^Arrears for/.test(item.preview.label) && b?.net === R(38466),
    detail: `${msg(r)} carry=${item?.preview?.amount} "${item?.preview?.label}" locked net=${b?.net}`.slice(0, 160),
  };
});

// ---------- Simple payroll (docs/DEPLOY.md: simple pay) ----------
// A second company on simple payroll, with no work location (no state):
// C (marked PF, which simple mode ignores) has 1 day and a half day of
// approved unpaid leave and 1 working day absent without leave; D joined
// on the 16th. ₹30,000 a month each.
const pmDays = PM_DAYS.length;
const freeWeekdays = PM_DAYS.filter((d) => {
  const weekday = new Date(`${d}T00:00:00Z`).getUTCDay();
  return weekday >= 1 && weekday <= 5 && !holidayDates.has(d) && d < `${PM}-16`;
});
const [LOP_FULL, LOP_HALF, ABSENT_DAY] = freeWeekdays;
let simpleCo;
await check("Simple payroll", "a company switched to simple payroll; the switch is in the settings history with who made it", async () => {
  const c = await call("POST", "/organization/companies", hr, { name: `Simple ${RUN} Pvt Ltd`, entityType: "private_limited", workingDays: [1, 2, 3, 4, 5, 6] });
  simpleCo = c.data?.company?._id;
  const bad = await call("PUT", `/payroll/settings/${simpleCo}`, prep.token, { mode: "easy" });
  const r = await call("PUT", `/payroll/settings/${simpleCo}`, prep.token, { mode: "simple" });
  const s = await call("GET", `/payroll/settings/${simpleCo}`, prep.token);
  const last = (s.data?.history || []).at(-1);
  return {
    pass: c.status === 201 && bad.status === 400 && Boolean(bad.data?.fields?.mode) && r.status === 200 && s.data?.settings?.mode === "simple" && s.data.settings.deductAbsences === false && last?.changes?.some((x) => x.field === "mode" && x.from === "statutory" && x.to === "simple") && Boolean(last?.by),
    detail: `${msg(c)} | bad ${bad.status} | ${msg(r)} | ${JSON.stringify(last?.changes)}`.slice(0, 160),
  };
});
const payC = await createIn("payc", { company: simpleCo });
const payD = await createIn("payd", { company: simpleCo, joiningDate: `${PM}-16` });
await Employee.updateOne({ _id: payC.id }, { $set: { "statutory.pfApplicable": true } });
await Attendance.insertMany([
  ...PM_DAYS.filter((d) => d !== LOP_FULL && d !== ABSENT_DAY).map((d) => (d === LOP_HALF ? { ...present(payC.id, d), status: "Half Day", workingMinutes: 270, totalMinutes: 270 } : present(payC.id, d))),
  ...PM_DAYS.filter((d) => d >= `${PM}-16`).map((d) => present(payD.id, d)),
]);
const leaveDay = (date) => new Date(`${date}T00:00:00+05:30`);
await LeaveRequest.insertMany([
  { employee: payC.id, leaveType: "LOP", startDate: leaveDay(LOP_FULL), endDate: leaveDay(LOP_FULL), dayType: "FullDay", reason: "Smoke: unpaid leave", status: "Approved", requestedDays: 1, paidDays: 0, unpaidDays: 1, allocationStatus: "Allocated" },
  { employee: payC.id, leaveType: "LOP", startDate: leaveDay(LOP_HALF), endDate: leaveDay(LOP_HALF), dayType: "HalfDay", halfDaySession: "SecondHalf", reason: "Smoke: unpaid half day", status: "Approved", requestedDays: 0.5, paidDays: 0, unpaidDays: 0.5, allocationStatus: "Allocated" },
]);
let simpleTemplate;
await check("Simple payroll", "salary preview: ₹3,60,000 a year is ₹30,000 a month, no PF / ESI / PT, even for C marked PF", async () => {
  const t = await call("POST", `/payroll/templates/${simpleCo}`, prep.token, { name: `Simple ${RUN}`, lines: [{ code: "BASIC", calculation: "percent_of_gross", rate: "100" }, { code: "SPECIAL", calculation: "remainder" }] });
  simpleTemplate = t.data?.template?._id;
  const p = await call("POST", "/payroll/assignments/preview", prep.token, { employeeId: payC.id, templateId: simpleTemplate, annualCtc: "360000", effectiveFrom: "2025-04-01", reason: "joining" });
  const b = p.data?.breakdown;
  return { pass: t.status === 201 && p.status === 200 && b.gross === R(30000) && b.estimatedNet === R(30000) && b.deductions.length === 0 && b.employer.length === 0 && /No statutory deductions/.test(b.notes?.[0] || ""), detail: `${msg(t)} | ${msg(p)} gross=${b?.gross} net=${b?.estimatedNet}` };
});
await check("Simple payroll", "salaries set; the salary list and My Salary say simple", async () => {
  const c = await call("POST", "/payroll/assignments", prep.token, { employeeId: payC.id, templateId: simpleTemplate, annualCtc: "360000", effectiveFrom: "2025-04-01", reason: "joining" });
  const d = await call("POST", "/payroll/assignments", prep.token, { employeeId: payD.id, templateId: simpleTemplate, annualCtc: "360000", effectiveFrom: `${PM}-16`, reason: "joining" });
  const roster = await call("GET", `/payroll/assignments?companyId=${simpleCo}`, prep.token);
  const mine = await call("GET", "/payroll/me", payC.token);
  return { pass: c.status === 201 && d.status === 201 && roster.data?.mode === "simple" && mine.data?.mode === "simple" && mine.data?.assignment?.gross === R(30000), detail: `${msg(c)} | ${msg(d)} | ${roster.data?.mode} ${mine.data?.mode}` };
});
await check("Salaries", "a company with no employees: an empty list and the count of active employees with no company", async () => {
  const co = await call("POST", "/organization/companies", hr, { name: `Empty Co ${RUN}`, entityType: "private_limited", workingDays: [1, 2, 3, 4, 5] });
  const roster = await call("GET", `/payroll/assignments?companyId=${co.data?.company?._id}`, prep.token);
  const expected = await Employee.countDocuments({ company: null, employmentStatus: { $in: ["active", "probation"] } });
  return {
    pass: co.status === 201 && roster.status === 200 && roster.data.rows.length === 0 && roster.data.withoutCompany === expected && !JSON.stringify(roster.data).includes("firstName"),
    detail: `${co.status} ${roster.status} rows=${roster.data?.rows?.length} withoutCompany=${roster.data?.withoutCompany} expected=${expected}`,
  };
});

let simpleRun;
const simpleView = async (token = prep.token) => (await call("GET", `/payroll/runs/${simpleRun}`, token)).data;
const lopOf = (days) => R(30000) - Math.round((R(30000) * (pmDays - days)) / pmDays / 100) * 100;
await check("Simple payroll", `run ${PM}: C loses 1.5 days of unpaid leave only (absence listed, not deducted), no PF, no state block; D paid from the 16th; no statutory rules used`, async () => {
  const r = await call("POST", "/payroll/runs", prep.token, { companyId: simpleCo, month: PM });
  simpleRun = r.data?.run?._id;
  const calc = await call("POST", `/payroll/runs/${simpleRun}/calculate`, prep.token);
  const view = await simpleView();
  const [c, d] = [entryFor(view, payC), entryFor(view, payD)];
  const dGross = Math.round((R(30000) * (pmDays - 15)) / pmDays / 100) * 100;
  return {
    pass:
      r.status === 201 &&
      calc.status === 200 &&
      view.run.snapshot.settings.mode === "simple" &&
      view.run.snapshot.settings.prorationBasis === "calendar" &&
      view.run.snapshot.rules.length === 0 &&
      view.unverifiedRules.length === 0 &&
      view.run.totals.blocking === 0 &&
      c?.days?.lop === 1.5 &&
      c?.notDeductedDays === 1 &&
      c?.gross === R(30000) &&
      c?.net === R(30000) - lopOf(1.5) &&
      c?.net % 100 === 0 &&
      c.flags.some((f) => f.code === "simple_mode_statutory") &&
      !c.flags.some((f) => f.code === "no_state") &&
      d?.gross === dGross &&
      d?.net === dGross,
    detail: `${msg(calc)} C lop=${c?.days?.lop} absent=${c?.notDeductedDays} net=${c?.net} want ${R(30000) - lopOf(1.5)} D=${d?.gross}/${dGross} rules=${view?.run?.snapshot?.rules?.length}`.slice(0, 160),
  };
});
await check("Simple payroll", "a manual deduction with a note; TDS is ignored in simple mode", async () => {
  const c = entryFor(await simpleView(), payC);
  const line = await call("POST", `/payroll/runs/${simpleRun}/entries/${c?._id}/one-offs`, prep.token, { kind: "other_deduction", amount: "300", reason: "Canteen" });
  const tds = await call("PUT", `/payroll/tds/${payC.id}`, prep.token, { companyId: simpleCo, month: PM, amount: "500" });
  const after = entryFor(await simpleView(), payC);
  return { pass: line.status === 201 && after?.net === R(30000) - lopOf(1.5) - R(300), detail: `${msg(line)} tds=${tds.status} net=${after?.net}` };
});
await check("Simple payroll", "approval refused if 'deduct absences' changed after the calculation; approved once it's back; no rules to verify", async () => {
  const sub = await call("POST", `/payroll/runs/${simpleRun}/submit`, prep.token);
  const on = await call("PUT", `/payroll/settings/${simpleCo}`, prep.token, { deductAbsences: true });
  const refused = await call("POST", `/payroll/runs/${simpleRun}/approve`, appr.token);
  const off = await call("PUT", `/payroll/settings/${simpleCo}`, prep.token, { deductAbsences: false });
  const ok = await call("POST", `/payroll/runs/${simpleRun}/approve`, appr.token);
  return {
    pass: sub.status === 200 && on.status === 200 && refused.status === 409 && /Recalculate first/.test(refused.data?.message || "") && off.status === 200 && ok.status === 200 && (ok.data?.unverified || []).length === 0,
    detail: `${msg(sub)} | refused ${msg(refused)} | ${msg(ok)}`.slice(0, 160),
  };
});
await check("Simple payroll", "locked: C's salary slip is marked simple, the PDF downloads, the net is as calculated", async () => {
  const lock = await call("POST", `/payroll/runs/${simpleRun}/lock`, appr.token);
  const mine = await call("GET", "/payslips/me", payC.token);
  const slip = mine.data?.payslips?.[0];
  const pdf = await rawGet(`/payslips/me/${slip?._id}/pdf`, payC.token);
  return {
    pass: lock.status === 200 && slip?.simple === true && slip.net === R(30000) - lopOf(1.5) - R(300) && pdf.status === 200 && pdf.text.startsWith("%PDF-"),
    detail: `${msg(lock)} simple=${slip?.simple} net=${slip?.net} pdf=${pdf.status}`,
  };
});

// ---------- Report ----------
const width =(key) => Math.max(key.length, ...results.map((r) => r[key].length));
const cols = ["area", "check", "result", "detail"];
const w = Object.fromEntries(cols.map((c) => [c, Math.min(width(c), c === "detail" ? 90 : 70)]));
console.log(cols.map((c) => c.padEnd(w[c])).join(" | "));
for (const r of results) console.log(cols.map((c) => r[c].slice(0, w[c]).padEnd(w[c])).join(" | "));
const failed = results.filter((r) => r.result === "FAIL").length;
console.log(`\n${results.length - failed} passed, ${failed} failed (run ${RUN})`);
process.exitCode = failed ? 1 : 0;
await finishScript();
