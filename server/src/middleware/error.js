// middleware/error.js
// Error responses carry the request id (requestContext.js adds it); the
// log gets the stack, the client never does.
import { logger } from "../shared/utils/logger.js";
import { logPath } from "./requestContext.js";

// Safe, user-facing messages for upload limits enforced by multer.
const UPLOAD_ERROR_MESSAGES = {
  LIMIT_FILE_SIZE: "File is too large. The maximum size is 5 MB.",
  LIMIT_FILE_COUNT: "Too many files uploaded.",
  LIMIT_UNEXPECTED_FILE: "Unexpected file field.",
};

export const notFound = (req, res) =>
  res.status(404).json({ message: "Route not found" });

export const errorHandler = (err, req, res, next) => {
  // Duplicate key (unique index): employeeId, email, one attendance/DAR per day
  if (err.code === 11000) {
    const field = Object.keys(err.keyPattern || {})[0];
    const labels = {
      email: "email address",
      employeeId: "employee ID",
      date: "attendance record for this date",
      reportDate: "report for this date",
    };
    return res.status(409).json({ message: `Duplicate value: ${labels[field] || field} already exists` });
  }

  // Malformed ObjectId, e.g. /employees/abc
  if (err.name === "CastError")
    return res.status(400).json({ message: "Invalid ID" });

  // Mongoose schema validation
  if (err.name === "ValidationError")
    return res.status(400).json({
      message: Object.values(err.errors).map(e => e.message).join(", "),
    });

  // Malformed JSON body
  if (err.type === "entity.parse.failed")
    return res.status(400).json({ message: "Invalid JSON in request body" });

  // Body larger than the 100kb limit set in app.js
  if (err.type === "entity.too.large")
    return res.status(413).json({ message: "Request body too large" });

  // Upload limits enforced by multer (file size, file count, unexpected field)
  if (err.name === "MulterError")
    return res.status(err.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({
      message: UPLOAD_ERROR_MESSAGES[err.code] || "Invalid file upload.",
    });

  // Services set statusCode; Express and body-parser set status.
  // Express 5 throws on invalid codes, so anything outside 400-599 becomes 500.
  const status = Number(err.statusCode ?? err.status);
  const code = Number.isInteger(status) && status >= 400 && status <= 599 ? status : 500;
  // Server-side only: the stack for real errors, a short line for refusals.
  if (code >= 500) logger.error("Unhandled error", { requestId: req.id, method: req.method, path: logPath(req), userId: req.user?._id ? String(req.user._id) : null, error: err });
  else logger.debug("Request refused", { requestId: req.id, status: code, message: err.message });
  res.status(code).json({
    message: code < 500 ? err.message : "Server error",
    // Optional per-field messages, e.g. { "tans.1.tan": "..." }.
    ...(code < 500 && err.fields ? { fields: err.fields } : {}),
  });
};