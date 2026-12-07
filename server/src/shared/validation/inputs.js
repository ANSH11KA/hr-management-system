// Shared request-body validators for tasks, help requests, DARs and
// performance reviews. Each returns the cleaned value or throws an error
// with status 400 and a message naming the field. `undefined` comes back
// when an optional field is missing, so callers can tell "not sent" from
// "cleared".
import mongoose from "mongoose";

import { isValidDateStr } from "../utils/time.js";

export const badRequest = (message) => Object.assign(new Error(message), { status: 400 });

const missing = (value) => value === undefined || value === null;

// Free text, trimmed. required: must be non-empty.
export const text = (value, { label, max, min = 0, required = false } = {}) => {
  if (missing(value)) {
    if (required) throw badRequest(`${label} is required.`);
    return undefined;
  }
  if (typeof value !== "string") throw badRequest(`${label} must be text.`);
  const v = value.trim();
  if (required && !v) throw badRequest(`${label} is required.`);
  if (v && v.length < min) throw badRequest(`${label} must be at least ${min} characters.`);
  if (max && v.length > max) throw badRequest(`${label} can be at most ${max} characters.`);
  return v;
};

// A YYYY-MM-DD calendar date.
export const dateStr = (value, { label, required = false } = {}) => {
  if (missing(value) || value === "") {
    if (required) throw badRequest(`${label} is required.`);
    return undefined;
  }
  if (!isValidDateStr(value)) throw badRequest(`${label} must be a valid date (YYYY-MM-DD).`);
  return value;
};

// One of a fixed list.
export const oneOf = (value, allowed, { label, required = false } = {}) => {
  if (missing(value)) {
    if (required) throw badRequest(`${label} is required.`);
    return undefined;
  }
  if (!allowed.includes(value)) throw badRequest(`${label} must be one of: ${allowed.join(", ")}.`);
  return value;
};

export const objectId = (value, { label, required = false } = {}) => {
  if (missing(value) || value === "") {
    if (required) throw badRequest(`${label} is required.`);
    return undefined;
  }
  if (!mongoose.Types.ObjectId.isValid(value)) throw badRequest(`${label} isn't valid.`);
  return String(value);
};

// A number in [min, max] with at most `decimals` decimals.
export const number = (value, { label, min = -Infinity, max = Infinity, decimals = 0, required = false } = {}) => {
  if (missing(value) || value === "") {
    if (required) throw badRequest(`${label} is required.`);
    return undefined;
  }
  const n = typeof value === "string" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isFinite(n)) throw badRequest(`${label} must be a number.`);
  if (n < min || n > max) throw badRequest(`${label} must be between ${min} and ${max}.`);
  const factor = 10 ** decimals;
  if (Math.abs(Math.round(n * factor) - n * factor) > 1e-9) {
    throw badRequest(decimals ? `${label} can have at most ${decimals} decimals.` : `${label} must be a whole number.`);
  }
  return n;
};

export const bool = (value, { label } = {}) => {
  if (missing(value)) return undefined;
  if (typeof value !== "boolean") throw badRequest(`${label} must be true or false.`);
  return value;
};
