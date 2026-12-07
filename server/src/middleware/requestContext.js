// A request id on every request: taken from a well-formed X-Request-Id
// header (e.g. from a proxy) or made here. It is sent back in the
// X-Request-Id header and added to every error response body
// ({ message, requestId }), so a user's report can be matched to the log.
// When the response finishes, one log line: method, path (the route pattern,
// so ids and tokens in the URL aren't logged), status, duration, user id.
import { randomUUID } from "node:crypto";

import { logger as defaultLogger } from "../shared/utils/logger.js";

const GOOD_ID = /^[\w-]{8,64}$/;

// The path to log: the matched route pattern (/api/roles/:id), otherwise
// the path with long segments (tokens, ids) masked. Never the query string.
export const logPath = (req) => {
  if (req.route?.path) return `${req.baseUrl || ""}${req.route.path}`;
  const path = String(req.originalUrl || req.url || "").split("?")[0];
  return path
    .split("/")
    .map((segment) => (/^[\w.~-]{20,}$/.test(segment) ? ":value" : segment))
    .join("/");
};

export const requestContext = ({ logger = defaultLogger } = {}) => (req, res, next) => {
  const incoming = req.get?.("x-request-id");
  req.id = incoming && GOOD_ID.test(incoming) ? incoming : randomUUID();
  res.setHeader("X-Request-Id", req.id);

  // Error bodies carry the request id, whoever sends them.
  const json = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode >= 400 && body && typeof body === "object" && !Array.isArray(body) && !("requestId" in body)) {
      return json({ ...body, requestId: req.id });
    }
    return json(body);
  };

  const started = process.hrtime.bigint();
  res.on("finish", () => {
    const durationMs = Math.round(Number(process.hrtime.bigint() - started) / 1e5) / 10;
    const fields = { requestId: req.id, method: req.method, path: logPath(req), status: res.statusCode, durationMs, userId: req.user?._id ? String(req.user._id) : null };
    if (res.statusCode >= 500) logger.error("request", fields);
    else logger.info("request", fields);
  });
  next();
};
