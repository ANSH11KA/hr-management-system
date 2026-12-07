// The email channel: transport choice (never real email off production),
// preferences, recipients, and the payslip email without amounts.
import { afterEach, describe, mock, test } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";

import { logTransport, maskEmail, smtpTransport, transportChoice } from "../src/modules/notifications/services/emailTransport.js";
import { buildEmail, emailDeps, sendEmails } from "../src/modules/notifications/services/emailChannel.js";
import { wantsEmail } from "../src/modules/notifications/services/notificationCategories.js";

const oid = () => new mongoose.Types.ObjectId();
const PROD = { EMAIL_TRANSPORT: "smtp", NODE_ENV: "production", MONGO_URI: "mongodb+srv://u:p@cluster.example.net/hrms?retryWrites=true", SMTP_HOST: "smtp.example.com", EMAIL_FROM: "hr@example.com" };

describe("transport choice", () => {
  test("log by default; SMTP only on production with the production database", () => {
    assert.equal(transportChoice({}).kind, "log");
    assert.equal(transportChoice(PROD).kind, "smtp");
  });

  test("never real email from hrms_dev or outside production", () => {
    const dev = transportChoice({ ...PROD, MONGO_URI: "mongodb+srv://u:p@cluster.example.net/hrms_dev" });
    assert.equal(dev.kind, "log");
    assert.match(dev.reason, /hrms_dev/);
    assert.equal(transportChoice({ ...PROD, NODE_ENV: "development" }).kind, "log");
    assert.equal(transportChoice({ ...PROD, SMTP_HOST: "" }).kind, "log");
  });

  test("the log transport sends nothing and masks the address", async () => {
    const lines = [];
    const out = await logTransport((line) => lines.push(line)).send({ to: "asha.rao@example.com", subject: "Hi", text: "Secret body" });
    assert.equal(out.delivered, false);
    assert.match(lines[0], /a\*\*\*@example\.com/);
    assert.doesNotMatch(lines[0], /asha|Secret body/);
    assert.equal(maskEmail("nobody"), "***");
  });

  test("SMTP settings come from env", async () => {
    let options;
    const sent = [];
    const t = smtpTransport({ ...PROD, SMTP_PORT: "465", SMTP_USER: "u", SMTP_PASS: "p" }, (o) => {
      options = o;
      return { sendMail: async (m) => sent.push(m) };
    });
    await t.send({ to: "a@example.com", subject: "S", text: "T" });
    assert.equal(options.secure, true);
    assert.deepEqual(options.auth, { user: "u", pass: "p" });
    assert.equal(sent[0].from, "hr@example.com");
  });
});

describe("what is emailed", () => {
  test("preferences per category; payslip email can't be switched off", () => {
    assert.equal(wantsEmail("leave", {}), true);
    assert.equal(wantsEmail("leave", { leave: { email: false } }), false);
    assert.equal(wantsEmail("payslip", { payslip: { email: false } }), true);
    assert.equal(wantsEmail("general", {}), false);
  });

  test("the payslip email has no amounts, only a link to sign in", () => {
    const mail = buildEmail({ type: "PAYSLIP_AVAILABLE", title: "Payslip", message: "Net pay ₹52,345.00 for 2026-11", link: "/payslips" }, { origin: "https://hr.example.com" });
    assert.doesNotMatch(mail.text, /52,345|₹/);
    assert.match(mail.text, /https:\/\/hr\.example\.com\/payslips/);
  });
});

describe("sendEmails", () => {
  afterEach(() => mock.restoreAll());

  test("to the user, or every HR inbox holder; skips inactive, address-less and opted-out users", async (t) => {
    const [asha, hr1, hr2, noMail] = [oid(), oid(), oid(), oid()];
    const sent = [];
    const before = emailDeps.transport;
    emailDeps.transport = { send: async (m) => sent.push(m) };
    t.after(() => {
      emailDeps.transport = before;
    });
    mock.method(emailDeps, "hrInboxUserIds", async () => [hr1, hr2]);
    mock.method(emailDeps, "users", async () => [
      { _id: asha, email: "asha@example.com" },
      { _id: hr1, email: "hr1@example.com" },
      { _id: hr2, email: "hr2@example.com" },
      { _id: noMail, email: "" },
    ]);
    mock.method(emailDeps, "preferences", async () => new Map([[String(hr2), { attendance: { email: false } }]]));
    const count = await sendEmails(
      [
        { recipient: asha, type: "LEAVE_APPROVED", title: "Leave approved", message: "Approved", link: "/leaves" },
        { recipient: null, recipientRole: "hr", type: "LATE_ARRIVAL", title: "Late", message: "Late" },
        { recipient: noMail, type: "TASK_ASSIGNED", title: "Task", message: "Task" },
      ],
      { origin: "http://localhost:5173" }
    );
    assert.equal(count, 2);
    assert.deepEqual(sent.map((m) => m.to), ["asha@example.com", "hr1@example.com"]);
    assert.match(sent[0].text, /http:\/\/localhost:5173\/leaves/);
  });
});
