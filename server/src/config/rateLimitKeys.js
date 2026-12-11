// Keys for the per-account rate limits (app.js). Pure.
//   byEmail  the email in the body (trimmed, lower case); without one, the IP
//   byUser   the user id in the Bearer token (not verified here: protect
//            does that; a forged id only limits itself); without one, the IP
// The value is hashed so the limiter's memory holds no addresses.
import crypto from "node:crypto";

import jwt from "jsonwebtoken";
import { ipKeyGenerator } from "express-rate-limit";

const digest = (value) => crypto.createHash("sha256").update(value).digest("hex").slice(0, 32);
const ipKey = (req) => `ip:${ipKeyGenerator(req.ip || "")}`;

export const byEmail = (req) => {
  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  return email ? `email:${digest(email)}` : ipKey(req);
};

export const byUser = (req) => {
  const header = req.headers?.authorization || "";
  const decoded = header.startsWith("Bearer ") ? jwt.decode(header.slice(7).trim()) : null;
  const id = decoded && typeof decoded === "object" && typeof decoded.id === "string" ? decoded.id : "";
  return id ? `user:${digest(id)}` : ipKey(req);
};
