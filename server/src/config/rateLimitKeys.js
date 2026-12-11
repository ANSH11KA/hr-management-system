// Keys for the per-account rate limits (app.js).
//   byEmail  the email in the body (trimmed, lower case); without one, the IP
//   byUser   the user id in the Bearer token, only when its signature is
//            valid (JWT_SECRET, as protect checks it); a missing, forged or
//            expired token counts against the IP instead, so nobody can use
//            up another person's limit by sending their user id
// The value is hashed so the limiter's memory holds no addresses or ids.
import crypto from "node:crypto";

import jwt from "jsonwebtoken";
import { ipKeyGenerator } from "express-rate-limit";

const digest = (value) => crypto.createHash("sha256").update(value).digest("hex").slice(0, 32);
const ipKey = (req) => `ip:${ipKeyGenerator(req.ip || "")}`;

export const byEmail = (req) => {
  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  return email ? `email:${digest(email)}` : ipKey(req);
};

// The limiter calls keyGenerator(req, res): the secret is read here, not
// taken as an argument.
export const byUser = (req) => userKey(req, process.env.JWT_SECRET);

export const userKey = (req, secret) => {
  const header = req.headers?.authorization || "";
  if (!secret || !header.startsWith("Bearer ")) return ipKey(req);
  try {
    const decoded = jwt.verify(header.slice(7).trim(), secret);
    const id = decoded && typeof decoded === "object" && typeof decoded.id === "string" ? decoded.id : "";
    return id ? `user:${digest(id)}` : ipKey(req);
  } catch {
    return ipKey(req);
  }
};
