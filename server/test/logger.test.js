import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { REDACTED, SENSITIVE_KEYS, createLogger, redact, redactText } from "../src/shared/utils/logger.js";
import { logPath, requestContext } from "../src/middleware/requestContext.js";
import { errorHandler } from "../src/middleware/error.js";

const capture = (env = {}) => {
  const lines = [];
  const logger = createLogger({ env: { LOG_LEVEL: "debug", ...env }, write: (level, line) => lines.push({ level, line }) });
  return { logger, lines, json: () => lines.map((l) => JSON.parse(l.line)) };
};

// What must never reach a log in clear.
const SECRETS = {
  password: "Monsoon2026!",
  newPassword: "Another#Pass1",
  token: "4f9c2a7d8e1b3c5a6f0d9e8c7b6a5f4e3d2c1b0a9f8e7d6c",
  authorization: "Bearer abc.def.ghi",
  jwt: "eyJhbGciOiJIUzI1NiJ9.eyJpZCI6IjEyMyJ9.c2lnbmF0dXJlLXZhbHVl",
  aadhaar: "1234 5678 9012",
  pan: "ABCDE1234F",
  accountNumber: "50100012344321",
  annualCtc: 600000,
  salary: 50000,
  gross: 4820000,
  net: 4640000,
  amount: 120000,
  tokenPassword: "dsc-token-pass",
  ekycPin: "4321",
  downloadKey: "KEY-9988",
  MONGO_URI: "mongodb+srv://admin:hunter2@cluster0.example.mongodb.net/hrms",
};

describe("redaction", () => {
  test("every sensitive key is masked, at any depth and in arrays", () => {
    const out = redact({ ...SECRETS, nested: { deeper: [{ ...SECRETS }] }, keep: "ok", count: 3 });
    for (const key of Object.keys(SECRETS)) {
      assert.equal(out[key], REDACTED, key);
      assert.equal(out.nested.deeper[0][key], REDACTED, `nested ${key}`);
    }
    assert.equal(out.keep, "ok");
    assert.equal(out.count, 3);
  });

  test("key matching ignores case, _ and -", () => {
    const out = redact({ Account_Number: "1", "annual-ctc": 1, PASSWORD: "x", NetPay: 5 });
    assert.deepEqual(out, { Account_Number: REDACTED, "annual-ctc": REDACTED, PASSWORD: REDACTED, NetPay: REDACTED });
  });

  test("secrets inside free text are masked too", () => {
    const text = redactText(
      `login eyJhbGciOiJIUzI1NiJ9.eyJpZCI6IjEyMyJ9.c2lnbmF0dXJl with Bearer tok.en-123 for PAN ABCDE1234F aadhaar 1234-5678-9012 a/c 50100012344321 db mongodb+srv://admin:hunter2@x.net/hrms invite 4f9c2a7d8e1b3c5a6f0d9e8c7b6a5f4e3d2c1b0a`
    );
    for (const secret of ["eyJhbGci", "tok.en-123", "ABCDE1234F", "1234-5678-9012", "50100012344321", "hunter2", "4f9c2a7d8e1b3c5a6f0d"]) assert.ok(!text.includes(secret), secret);
    assert.match(text, /Bearer \[REDACTED\]/);
    assert.equal(redactText("retry with password=Monsoon2026! and token: abc123"), "retry with password=[REDACTED] and token: [REDACTED]");
  });

  test("the list covers each category the plan names", () => {
    for (const key of ["password", "token", "salary", "annualctc", "aadhaar", "pan", "accountnumber", "tokenpassword", "ekycpin", "downloadkey"]) assert.ok(SENSITIVE_KEYS.includes(key), key);
  });

  test("errors keep name, message and stack (server-side); cycles don't crash", () => {
    const error = Object.assign(new Error("Boom for 50100012344321"), { statusCode: 500 });
    const out = redact(error);
    assert.equal(out.name, "Error");
    assert.equal(out.message, `Boom for ${REDACTED}`);
    assert.match(out.stack, /Error: Boom/);
    const loop = { a: 1 };
    loop.self = loop;
    assert.equal(redact(loop).self, "[Circular]");
  });
});

describe("the logger", () => {
  test("JSON lines with level and message; nothing sensitive in the output", () => {
    const { logger, lines, json } = capture();
    logger.info("Signed in", { user: { email: "a@x.com", password: "Monsoon2026!" }, token: SECRETS.token });
    const [entry] = json();
    assert.equal(entry.level, "info");
    assert.equal(entry.msg, "Signed in");
    assert.equal(entry.user.password, REDACTED);
    assert.ok(!lines[0].line.includes("Monsoon2026!"));
    assert.ok(!lines[0].line.includes(SECRETS.token));
  });

  test("LOG_LEVEL filters; silent logs nothing; errors and warnings go to the error stream", () => {
    const warnOnly = capture({ LOG_LEVEL: "warn" });
    warnOnly.logger.info("hidden");
    warnOnly.logger.debug("hidden");
    warnOnly.logger.warn("shown");
    warnOnly.logger.error("shown too");
    assert.deepEqual(warnOnly.json().map((e) => e.msg), ["shown", "shown too"]);
    const silent = capture({ LOG_LEVEL: "silent" });
    silent.logger.error("nothing");
    assert.equal(silent.lines.length, 0);
    assert.equal(capture({ LOG_LEVEL: "nonsense" }).logger.level(), "info");
  });

  test("an error's stack is a top-level field; pretty format is one readable line plus the stack", () => {
    const { logger, json } = capture();
    logger.error("Unhandled error", { error: new Error("bad") });
    assert.match(json()[0].stack, /Error: bad/);
    const pretty = capture({ LOG_FORMAT: "pretty" });
    pretty.logger.info("request", { method: "GET", status: 200 });
    assert.match(pretty.lines[0].line, /^\d\d:\d\d:\d\d INFO {2}request method=GET status=200$/);
  });

  test("child loggers carry their bindings", () => {
    const { logger, json } = capture();
    logger.child({ requestId: "req-12345678" }).info("x");
    assert.equal(json()[0].requestId, "req-12345678");
  });
});

// A minimal req/res pair for the middleware.
const fakeHttp = ({ headers = {}, method = "GET", url = "/api/roles/64b000000000000000000001?search=x" } = {}) => {
  const res = new EventEmitter();
  res.statusCode = 200;
  res.headers = {};
  res.setHeader = (k, v) => (res.headers[k.toLowerCase()] = v);
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (body) => {
    res.body = body;
    return res;
  };
  const req = { method, originalUrl: url, url, headers, get: (k) => headers[k.toLowerCase()] };
  return { req, res };
};

describe("request ids and request logs", () => {
  test("every request gets an id (or keeps a well-formed incoming one), sent back in a header", () => {
    const { logger } = capture();
    const a = fakeHttp();
    requestContext({ logger })(a.req, a.res, () => {});
    assert.match(a.req.id, /^[0-9a-f-]{36}$/);
    assert.equal(a.res.headers["x-request-id"], a.req.id);
    const b = fakeHttp({ headers: { "x-request-id": "edge-1234abcd" } });
    requestContext({ logger })(b.req, b.res, () => {});
    assert.equal(b.req.id, "edge-1234abcd");
    const c = fakeHttp({ headers: { "x-request-id": "bad id with spaces <script>" } });
    requestContext({ logger })(c.req, c.res, () => {});
    assert.notEqual(c.req.id, "bad id with spaces <script>");
  });

  test("error bodies carry the request id; successful ones are left alone", () => {
    const { logger } = capture();
    const { req, res } = fakeHttp();
    requestContext({ logger })(req, res, () => {});
    res.status(200).json({ ok: true });
    assert.deepEqual(res.body, { ok: true });
    res.status(404).json({ message: "Route not found" });
    assert.deepEqual(res.body, { message: "Route not found", requestId: req.id });
  });

  test("one line per request: method, route path (no ids, tokens or query), status, duration, user", () => {
    const { logger, json } = capture();
    const { req, res } = fakeHttp();
    requestContext({ logger })(req, res, () => {});
    req.user = { _id: "64b0000000000000000000aa" };
    req.baseUrl = "/api";
    req.route = { path: "/roles/:id" };
    res.statusCode = 403;
    res.emit("finish");
    const [entry] = json();
    assert.deepEqual(
      { msg: entry.msg, method: entry.method, path: entry.path, status: entry.status, userId: entry.userId, requestId: entry.requestId },
      { msg: "request", method: "GET", path: "/api/roles/:id", status: 403, userId: "64b0000000000000000000aa", requestId: req.id }
    );
    assert.equal(typeof entry.durationMs, "number");
  });

  test("unmatched paths mask long segments (invite tokens) and drop the query", () => {
    assert.equal(logPath({ originalUrl: "/api/auth/invite/4f9c2a7d8e1b3c5a6f0d9e8c?x=1" }), "/api/auth/invite/:value");
    assert.equal(logPath({ originalUrl: "/api/nope" }), "/api/nope");
  });
});

describe("error responses", () => {
  test("a 500 hides the message and stack from the client and includes the request id", () => {
    const { req, res } = fakeHttp();
    requestContext({ logger: capture().logger })(req, res, () => {});
    errorHandler(new Error("database password hunter2 leaked"), req, res, () => {});
    assert.equal(res.statusCode, 500);
    assert.deepEqual(res.body, { message: "Server error", requestId: req.id });
  });

  test("a refusal keeps its message and fields, with the request id", () => {
    const { req, res } = fakeHttp();
    requestContext({ logger: capture().logger })(req, res, () => {});
    errorHandler(Object.assign(new Error("Give a reason."), { statusCode: 400, fields: { reason: "Required." } }), req, res, () => {});
    assert.deepEqual(res.body, { message: "Give a reason.", fields: { reason: "Required." }, requestId: req.id });
  });
});

test("server code logs through the logger, not console (scripts and config excepted)", () => {
  const src = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
  const files = (dir) => readdirSync(dir).flatMap((n) => (statSync(path.join(dir, n)).isDirectory() ? files(path.join(dir, n)) : n.endsWith(".js") ? [path.join(dir, n)] : []));
  const allowed = /[\\/](scripts|config)[\\/]|[\\/]seed\.js$|dbProfiler\.js$|logger\.js$/;
  const offenders = files(src)
    .filter((f) => !allowed.test(f))
    .filter((f) => /console\.(log|error|warn|info|debug)\(/.test(readFileSync(f, "utf8")))
    .map((f) => path.relative(src, f));
  assert.deepEqual(offenders, []);
});
