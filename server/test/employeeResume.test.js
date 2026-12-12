// The resume (one current file), certifications and "education not
// applicable" on the server: replace removes the earlier file, remove,
// the employee's own replace tells HR without details, managers never see
// these files, and nothing of them in logs. No database (models mocked).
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
const fileStore = await import("../src/shared/storage/fileStore.js");
const service = await import("../src/modules/employees/services/employeeBackgroundService.js");
const { withoutBackground } = await import("../src/modules/employees/controllers/employee.js");
const { decrypt } = await import("../src/modules/employees/utils/employeeEncryption.js");
const { normaliseBackground } = await import("../src/shared/validation/employeeBackground.js");
const { redact } = await import("../src/shared/utils/logger.js");
const { routeSource } = await import("./helpers/routeSource.js");

const oid = () => new mongoose.Types.ObjectId();
const status = (code) => (error) => error.statusCode === code;
const chain = (value) => ({ select: () => chain(value), populate: () => chain(value), limit: () => chain(value), lean: async () => value, then: (ok, ko) => Promise.resolve(value).then(ok, ko) });
const meta = (file, type) => ({ documentType: type, originalName: file.originalname, filename: file.filename, mimeType: "application/pdf", size: 10 });
const row = (documents = [], extra = {}) => ({ _id: oid(), employeeId: "EMP010", personal: { firstName: "Asha", lastName: "Rao", dateOfBirth: new Date("1995-06-15") }, phone: "9876500000", documents, education: [], emergencyContact: {}, previousEmployment: {}, backgroundData: "", ...extra });
const removed = [];
const store = { driver: "test", remove: async (area, name) => { removed.push([area, name]); return true; } };

afterEach(() => {
  mock.restoreAll();
  fileStore.setFileStoreForTests(null);
  removed.length = 0;
});
const quietHr = () => {
  mock.method(Permission, "findOne", () => chain(null));
  mock.method(Role, "aggregate", async () => []);
  mock.method(User, "find", () => chain([{ _id: oid(), role: "hr" }]));
  return mock.method(Notification, "insertMany", async (items) => items);
};

describe("the resume", () => {
  test("a new one replaces every earlier resume and removes their files; other documents kept", async () => {
    const old = { _id: oid(), documentType: "Resume", filename: "old-resume", originalName: "cv-2023.pdf", uploadedAt: new Date("2025-01-01") };
    const other = { _id: oid(), documentType: "Aadhaar Card", filename: "aadhaar" };
    const emp = row([old, other]);
    mock.method(Employee, "findById", () => chain(emp));
    fileStore.setFileStoreForTests(store);
    const update = mock.method(Employee, "updateOne", async () => ({ matchedCount: 1 }));
    const out = await service.replaceResume(emp._id, { originalname: "cv-2026.pdf", filename: "new-resume" }, meta, { _id: oid() });
    assert.equal(out.resume.originalName, "cv-2026.pdf");
    const [push, pull] = update.mock.calls.map((c) => c.arguments[1]);
    assert.equal(push.$push.documents.documentType, "Resume");
    assert.equal(push.$push["verification.audit"].$each[0].action, "replaced");
    assert.deepEqual(pull.$pull.documents._id.$in.map(String), [String(old._id)], "only the old resume");
    assert.deepEqual(removed, [["employees", "old-resume"]]);
  });

  test("the first one: nothing removed", async () => {
    const emp = row([]);
    mock.method(Employee, "findById", () => chain(emp));
    fileStore.setFileStoreForTests(store);
    const update = mock.method(Employee, "updateOne", async () => ({ matchedCount: 1 }));
    await service.replaceResume(emp._id, { originalname: "cv.pdf", filename: "f" }, meta, {});
    assert.equal(update.mock.calls.length, 1);
    assert.equal(update.mock.calls[0].arguments[1].$push["verification.audit"].$each[0].action, "added");
    assert.deepEqual(removed, []);
  });

  test("remove: every resume and its file; 404 when there is none", async () => {
    const emp = row([{ _id: oid(), documentType: "Resume", filename: "r1" }]);
    mock.method(Employee, "findById", () => chain(emp));
    fileStore.setFileStoreForTests(store);
    mock.method(Employee, "updateOne", async () => ({ matchedCount: 1 }));
    assert.deepEqual(await service.removeResume(emp._id, {}), { resume: null });
    assert.deepEqual(removed, [["employees", "r1"]]);
    mock.restoreAll();
    mock.method(Employee, "findById", () => chain(row([])));
    await assert.rejects(service.removeResume(String(oid()), {}), status(404));
  });

  test("the employee's own: HR told, without the file or its name", async () => {
    const emp = row([]);
    mock.method(Employee, "findById", () => chain(emp));
    mock.method(Employee, "updateOne", async () => ({ matchedCount: 1 }));
    const sent = quietHr();
    await service.replaceResume(emp._id, { originalname: "asha-private-cv.pdf", filename: "f" }, meta, { _id: oid() }, { self: true });
    const notes = sent.mock.calls.flatMap((c) => c.arguments[0]);
    assert.equal(notes[0].message, "Asha Rao (EMP010) uploaded a new resume.");
    assert.doesNotMatch(JSON.stringify(notes), /asha-private-cv/);
  });

  test("no file, or a bad id: 400; unknown employee: 404", async () => {
    await assert.rejects(service.replaceResume(String(oid()), null, meta, {}), status(400));
    await assert.rejects(service.replaceResume("x", { filename: "f" }, meta, {}), status(400));
    mock.method(Employee, "findById", () => chain(null));
    await assert.rejects(service.replaceResume(String(oid()), { filename: "f" }, meta, {}), status(404));
  });

  test("shown with the background: the latest only; HR and the employee may change it", async () => {
    const emp = row([
      { _id: oid(), documentType: "Resume", originalName: "old.pdf", uploadedAt: new Date("2024-01-01") },
      { _id: oid(), documentType: "Resume", originalName: "new.pdf", uploadedAt: new Date("2026-01-01") },
    ]);
    mock.method(Employee, "findById", () => chain(emp));
    const self = await service.getBackground(emp._id, { orgScope: false, viewerEmployeeId: emp._id });
    assert.equal(self.resume.originalName, "new.pdf");
    assert.deepEqual([self.canEdit, self.canEditResume], [false, true]);
    await assert.rejects(service.getBackground(emp._id, { orgScope: false, viewerEmployeeId: oid() }), status(403));
  });

  test("routes: HR with employee.update; the employee only their own", () => {
    const src = routeSource("employees.routes.js");
    assert.match(src, /r\.put\("\/employees\/:id\/resume", protect, requirePermission\("employee\.update"\), employeeUpload, background\.putResume\)/);
    assert.match(src, /r\.delete\("\/employees\/:id\/resume", protect, requirePermission\("employee\.update"\), background\.deleteResume\)/);
    assert.match(src, /r\.put\("\/employees\/me\/resume", protect, requireEmployeeProfile, employeeUpload, background\.putMyResume\)/);
    assert.ok(src.indexOf('"/employees/me/resume"') < src.indexOf('"/employees/:id/resume"'), "/me before /:id");
  });
});

describe("certifications and not applicable", () => {
  const bg = (extra = {}) => ({
    education: [],
    certifications: [{ name: "AWS Solutions Architect", issuedBy: "Amazon Web Services", issueDate: "2024-05-10", validUntil: "", number: "AWS-1", file: null }],
    emergencyContacts: [{ name: "Meera Rao", relation: "Mother", phone: "9876543210", address: "12 Lake Road, Pune" }, {}],
    isFresher: true,
    employmentHistory: [],
    references: [{}, {}],
    ...extra,
  });

  test("encrypted with the rest; read back", async () => {
    const emp = row([]);
    mock.method(Employee, "findById", () => chain(emp));
    const update = mock.method(Employee, "updateOne", async () => ({ matchedCount: 1 }));
    await service.saveBackground(emp._id, { background: bg({ educationNotApplicable: true }) }, { _id: oid() });
    const set = update.mock.calls[0].arguments[1].$set;
    assert.doesNotMatch(set.backgroundData, /AWS/);
    const stored = JSON.parse(decrypt(set.backgroundData));
    assert.equal(stored.certifications[0].name, "AWS Solutions Architect");
    assert.equal(stored.educationNotApplicable, true);
    const back = service.backgroundOf({ ...emp, backgroundData: set.backgroundData });
    assert.equal(back.certifications[0].issuedBy, "Amazon Web Services");
    assert.equal(back.educationNotApplicable, true);
  });

  test("a certification's file must be this employee's document", async () => {
    const emp = row([]);
    mock.method(Employee, "findById", () => chain(emp));
    const certs = [{ ...bg().certifications[0], file: String(oid()) }];
    await assert.rejects(service.saveBackground(emp._id, { background: bg({ certifications: certs }) }, {}), (e) => e.statusCode === 400 && Boolean(e.fields["background.certifications.0.file"]));
  });

  test("the employee's contacts change keeps certifications and not applicable", async () => {
    const before = service.storedFrom(normaliseBackground(bg({ educationNotApplicable: true })));
    const emp = row([], { backgroundData: before.backgroundData });
    mock.method(Employee, "findById", () => chain(emp));
    const update = mock.method(Employee, "updateOne", async () => ({ matchedCount: 1 }));
    quietHr();
    await service.saveOwnContacts(emp._id, { emergencyContacts: [{ name: "Arjun Rao", relation: "Brother", phone: "9988776655", address: "4 Hill Street, Pune" }] }, { _id: oid() });
    const stored = JSON.parse(decrypt(update.mock.calls[0].arguments[1].$set.backgroundData));
    assert.equal(stored.certifications.length, 1);
    assert.equal(stored.educationNotApplicable, true);
  });

  test("uploads of kind certification are typed Certification", async () => {
    mock.method(Employee, "updateOne", async () => ({ matchedCount: 1 }));
    const out = await service.addBackgroundDocument(String(oid()), { file: { originalname: "aws.pdf", filename: "f" }, kind: "certification" }, meta);
    assert.equal(out.document.documentType, "Certification");
  });
});

describe("privacy", () => {
  test("a manager's view of the record leaves out certificates, certifications, experience letters and the resume", () => {
    const out = withoutBackground({ _id: "x", documents: [{ documentType: "Resume" }, { documentType: "Certification" }, { documentType: "Qualification Certificate" }, { documentType: "Experience Letter" }, { documentType: "Offer Letter" }] });
    assert.deepEqual(out.documents.map((d) => d.documentType), ["Offer Letter"]);
  });
  test("logs never carry certifications", () => {
    const out = JSON.stringify(redact({ body: { background: { certifications: [{ name: "AWS Solutions Architect", number: "AWS-77" }] }, certifications: [{ name: "CCNA" }] } }));
    assert.doesNotMatch(out, /AWS Solutions|AWS-77|CCNA/);
  });
  test("resume and certification are document types of the record", () => {
    const types = Employee.schema.path("documents").schema.path("documentType").enumValues;
    assert.ok(types.includes("Resume") && types.includes("Certification"));
  });
});
