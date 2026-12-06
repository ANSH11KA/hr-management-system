// API smoke test of Company Profile and the Day 4 flows, against the dev
// database only:
//
//   npm run dev          (in another terminal; the API on hrms_dev)
//   npm run smoke:dev    node --env-file=.env.development.local scripts-dev/smoke.mjs
//
// Refuses to run unless EXPECTED_DB_NAME is hrms_dev, the connection string
// points at hrms_dev, and the running API uses that same database. Creates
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
import { runCompOffCreditJob, runMonthlyCreditJob } from "../src/modules/leave/services/leavePolicyService.js";
import { addDays, isWeeklyOff } from "../src/shared/utils/rules.js";
import { todayStr } from "../src/shared/utils/time.js";

const DEV_DB = "hrms_dev";
if (process.env.EXPECTED_DB_NAME !== DEV_DB || dbNameFromUri(process.env.MONGO_URI) !== DEV_DB) {
  console.error(`Refusing to run: the smoke test only runs against ${DEV_DB}. Use npm run smoke:dev (loads .env.development.local).`);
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
await check("Company", "save settings section", async () =>
  expect(
    await call("PUT", `/organization/companies/${companyId}/settings`, hr, {
      country: "India",
      currency: "INR",
      timezone: "Asia/Kolkata",
      financialYearStartMonth: 4,
      dateFormat: "DD/MM/YYYY",
      language: "en",
      workingDays: [1, 2, 3, 4, 5, 6],
    }),
    200
  ));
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

// ---------- Report ----------
const width = (key) => Math.max(key.length, ...results.map((r) => r[key].length));
const cols = ["area", "check", "result", "detail"];
const w = Object.fromEntries(cols.map((c) => [c, Math.min(width(c), c === "detail" ? 90 : 70)]));
console.log(cols.map((c) => c.padEnd(w[c])).join(" | "));
for (const r of results) console.log(cols.map((c) => r[c].slice(0, w[c]).padEnd(w[c])).join(" | "));
const failed = results.filter((r) => r.result === "FAIL").length;
console.log(`\n${results.length - failed} passed, ${failed} failed (run ${RUN})`);
process.exitCode = failed ? 1 : 0;
await finishScript();
