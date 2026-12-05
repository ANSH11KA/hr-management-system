// middleware/error.js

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

  console.error(err); // log internally, never send the stack to the client
  // Services set statusCode; Express and body-parser set status.
  // Express 5 throws on invalid codes, so anything outside 400-599 becomes 500.
  const status = Number(err.statusCode ?? err.status);
  const code = Number.isInteger(status) && status >= 400 && status <= 599 ? status : 500;
  res.status(code).json({
    message: code < 500 ? err.message : "Server error",
    // Optional per-field messages, e.g. { "tans.1.tan": "..." }.
    ...(code < 500 && err.fields ? { fields: err.fields } : {}),
  });
};