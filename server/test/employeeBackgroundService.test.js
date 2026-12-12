// Education, emergency contacts, previous employment and references on
// the server: who sees and changes them, encryption at rest, linked
// files, managers never seeing them, and nothing of them in logs.
// No database access (models mocked).
import { describe, test, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import mongoose from "mongoose";

process.env.EMPLOYEE_DATA_KEY ||= crypto.randomBytes(32).toString("base64");

const { default: Employee } = await import("../src/modules/employees/models/Employee.js");
const { default: Notification } = await import("../src/modules/notifications/models/Notification.js");
const { default: Permission } = await import("../src/modules/users/models/Permission.js");
const { default: User } = await import("../src/modules/users/models/User.js");
const { default: Role } = await import("../src/modules/users/models/Role.js");
const service = await import("../src/modules/employees/services/employeeBackgroundService.js");
const { withoutBackground } = await import("../src/modules/employees/controllers/employee.js");
const { decrypt } = await import("../src/modules/employees/utils/employeeEncryption.js");
const { redact } = await import("../src/shared/utils/logger.js");
const { categoryOf } = await import("../src/modules/notifications/services/notificationCategories.js");
const { routeSource } = await import("./helpers/routeSource.js");

const oid = () => new mongoose.Types.ObjectId();
const status = (code) => (error) => error.statusCode === code;
const chain = (value) => ({ select: () => chain(value), populate: () => chain(value), limit: () => chain(value), lean: async () => value, then: (ok, ko) => Promise.resolve(value).then(ok, ko) });

const certId = oid();
const employeeRow = (extra = {}) => ({
  _id: oid(),
  employeeId: "EMP010",
  phone: "9876500000",
  personal: { firstName: "Asha", lastName: "Rao", dateOfBirth: new Date("1995-06-15") },
  documents: [{ _id: certId, documentType: "Qualification Certificate", originalName: "degree.pdf", uploadedAt: new Date() }],
  education: [],
  emergencyContact: {},
  previousEmployment: {},
  backgroundData: "",
  ...extra,
});
const background = (extra = {}) => ({
  education: [{ level: "Graduate", course: "B.Com", specialization: "", institution: "Example College", boardOrUniversity: "Example University", passingYear: "2016", marksType: "percentage", marks: "72.5", rollNumber: "", certificate: String(certId) }],
  emergencyContacts: [{ name: "Meera Rao", relation: "Mother", phone: "9876543210", email: "", address: "12 Lake Road, Pune" }, {}],
  isFresher: false,
  employmentHistory: [{ company: "Acme Pvt Ltd", designation: "Accountant", fromDate: "2017-01-02", toDate: "2022-03-31" }],
  references: [{ name: "Ravi Menon", company: "Acme Pvt Ltd", designation: "Finance Manager", phone: "9123456780", email: "ravi@example.com" }, {}],
  ...extra,
});

afterEach(() => mock.restoreAll());

describe("who sees them", () => {
  test("HR and the employee; a manager or anyone else gets 403", async () => {
    const row = employeeRow();
    mock.method(Employee, "findById", () => chain(row));
    assert.equal((await service.getBackground(row._id, { orgScope: true })).canEdit, true);
    const self = await service.getBackground(row._id, { orgScope: false, viewerEmployeeId: row._id });
    assert.deepEqual([self.canEdit, self.canEditContacts], [false, true]);
    await assert.rejects(service.getBackground(row._id, { orgScope: false, viewerEmployeeId: oid() }), status(403));
  });

  test("the employee record without them for a manager", () => {
    const view = { _id: "x", personal: { firstName: "Asha" }, education: [{}], educationNotApplicable: false, emergencyContact: { phone: "9876543210" }, previousEmployment: { companyName: "Acme" }, backgroundData: "enc" };
    const out = withoutBackground(view);
    assert.deepEqual(Object.keys(out).sort(), ["_id", "personal"]);
  });

  test("routes: HR edits; managers' lists and records leave them out; the employee changes only contacts", () => {
    const src = routeSource("employees.routes.js");
    assert.match(src, /r\.put\("\/employees\/:id\/background", protect, requirePermission\("employee\.update"\)/);
    assert.match(src, /r\.put\("\/employees\/me\/emergency-contacts", protect, requireEmployeeProfile/);
    assert.doesNotMatch(src, /r\.put\("\/employees\/me\/background"/);
  });
});

describe("HR saves", () => {
  test("checked, education as rows, the rest encrypted; legacy fields cleared; audited", async () => {
    const row = employeeRow();
    mock.method(Employee, "findById", () => chain(row));
    const update = mock.method(Employee, "updateOne", async () => ({ matchedCount: 1 }));
    await service.saveBackground(row._id, { background: background() }, { _id: oid() });
    const [, change] = update.mock.calls[0].arguments;
    assert.equal(change.$set.education[0].qualification, "B.Com");
    assert.equal(String(change.$set.education[0].certificate), String(certId));
    assert.doesNotMatch(change.$set.backgroundData, /Meera|9876543210|Ravi/, "encrypted");
    const stored = JSON.parse(decrypt(change.$set.backgroundData));
    assert.equal(stored.emergencyContacts[0].name, "Meera Rao");
    assert.equal(stored.references.length, 1);
    assert.equal(change.$set["emergencyContact.phone"], "");
    assert.equal(change.$push["verification.audit"].$each[0].field, "background");
  });

  test("errors keyed like the form, 400", async () => {
    const row = employeeRow();
    mock.method(Employee, "findById", () => chain(row));
    await assert.rejects(service.saveBackground(row._id, { background: background({ emergencyContacts: [{ name: "Meera Rao", relation: "Mother", phone: "9876500000", address: "Pune" }] }) }, {}), (e) => e.statusCode === 400 && /own number/.test(e.fields["background.emergencyContacts.0.phone"]));
  });

  test("a linked file must be one of this employee's documents", async () => {
    const row = employeeRow({ documents: [] });
    mock.method(Employee, "findById", () => chain(row));
    await assert.rejects(service.saveBackground(row._id, { background: background() }, {}), (e) => e.statusCode === 400 && Boolean(e.fields["background.education.0.certificate"]));
  });
});

describe("the employee changes their emergency contacts", () => {
  test("only the contacts change; other sections kept; HR told without the details", async () => {
    const { storedFrom } = service;
    const before = storedFrom((await import("../src/shared/validation/employeeBackground.js")).normaliseBackground(background()));
    const row = employeeRow({ backgroundData: before.backgroundData });
    mock.method(Employee, "findById", () => chain(row));
    const update = mock.method(Employee, "updateOne", async () => ({ matchedCount: 1 }));
    const hrUser = oid();
    const otherHr = oid();
    mock.method(Permission, "findOne", () => chain(null));
    mock.method(Role, "aggregate", async () => []);
    mock.method(User, "find", () => chain([{ _id: otherHr, role: "hr" }, { _id: hrUser, role: "hr" }]));
    const inserted = mock.method(Notification, "insertMany", async (items) => items);
    await service.saveOwnContacts(row._id, { emergencyContacts: [{ name: "Arjun Rao", relation: "Brother", phone: "9988776655", address: "4 Hill Street, Pune" }], education: [], isFresher: true }, { _id: hrUser });
    const stored = JSON.parse(decrypt(update.mock.calls[0].arguments[1].$set.backgroundData));
    assert.equal(stored.emergencyContacts[0].name, "Arjun Rao");
    assert.equal(stored.isFresher, false, "not changed by the employee");
    assert.equal(stored.employmentHistory[0].company, "Acme Pvt Ltd");
    assert.equal(update.mock.calls[0].arguments[1].$set.education, undefined, "education untouched");
    assert.equal(update.mock.calls[0].arguments[1].$push["verification.audit"].$each[0].source, "employee");
    const sent = inserted.mock.calls.flatMap((call) => call.arguments[0]);
    assert.deepEqual(sent.map((n) => String(n.recipient)), [String(otherHr)], "other HR users, not the one acting");
    assert.equal(sent[0].message, "Asha Rao (EMP010) updated their emergency contacts.");
    assert.doesNotMatch(JSON.stringify(sent), /Arjun|9988776655/);
  });

  test("saved even when the notice can't be sent", async () => {
    const row = employeeRow();
    mock.method(Employee, "findById", () => chain(row));
    const update = mock.method(Employee, "updateOne", async () => ({ matchedCount: 1 }));
    mock.method(Permission, "findOne", () => { throw new Error("db down"); });
    await service.saveOwnContacts(row._id, { emergencyContacts: [{ name: "Arjun Rao", relation: "Brother", phone: "9988776655", address: "4 Hill Street, Pune" }] }, {});
    assert.equal(update.mock.callCount(), 1);
  });

  test("checked the same way", async () => {
    const row = employeeRow();
    mock.method(Employee, "findById", () => chain(row));
    await assert.rejects(service.saveOwnContacts(row._id, { emergencyContacts: [{}] }, {}), status(400));
  });
});

describe("older records", () => {
  test("the single contact and previous employer are read until saved", () => {
    const out = service.backgroundOf(employeeRow({ emergencyContact: { name: "Old Contact", phone: "9876543210" }, previousEmployment: { companyName: "Old Co", designation: "Clerk", experienceYears: 2 } }));
    assert.equal(out.legacy, true);
    assert.equal(out.emergencyContacts[0].name, "Old Contact");
    assert.equal(out.employmentHistory[0].company, "Old Co");
  });
});

describe("certificate and experience letter uploads", () => {
  test("typed by kind; unknown kinds refused", async () => {
    const push = mock.method(Employee, "updateOne", async () => ({ matchedCount: 1 }));
    const meta = (file, type) => ({ documentType: type, originalName: file.originalname, filename: "f", mimeType: "application/pdf", size: 1 });
    const out = await service.addBackgroundDocument(String(oid()), { file: { originalname: "letter.pdf" }, kind: "experienceLetter" }, meta);
    assert.equal(out.document.documentType, "Experience Letter");
    assert.equal(push.mock.calls[0].arguments[1].$push.documents.documentType, "Experience Letter");
    await assert.rejects(service.addBackgroundDocument(String(oid()), { file: {}, kind: "salarySlip" }, meta), status(400));
  });
});

describe("privacy", () => {
  test("logs never carry the sections", () => {
    const out = JSON.stringify(redact({ body: { background: background(), emergencyContacts: [{ phone: "9876543210" }], education: [{ marks: "72" }], references: [{ name: "Ravi" }], employmentHistory: [{}] } }));
    assert.doesNotMatch(out, /Meera|Ravi|72\.5|Acme/);
  });
  test("the background is never selected by default", () => {
    assert.equal(Employee.schema.path("backgroundData").options.select, false);
  });
  test("HR notification category", () => assert.equal(categoryOf("EMPLOYEE_CONTACTS_UPDATED"), "employees"));
});
