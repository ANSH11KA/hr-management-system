import { validateIfsc } from "../utils/companyValidators.js";

// IFSC -> bank and branch, through a public directory (default: Razorpay's
// free IFSC API). Only the IFSC code (a public bank-branch identifier) is
// sent. Results are cached in memory; failures never block the user, who
// can type the bank and branch by hand.
//
// IFSC_LOOKUP_URL: base URL (GET <base>/<IFSC>), or "off" to disable.

const DAY = 24 * 60 * 60 * 1000;

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

export const createIfscLookup = ({
  fetchImpl = globalThis.fetch,
  baseUrl = process.env.IFSC_LOOKUP_URL || "https://ifsc.razorpay.com",
  ttlMs = DAY,
  notFoundTtlMs = 60 * 60 * 1000,
  maxEntries = 1000,
  timeoutMs = 4000,
  now = () => Date.now(),
} = {}) => {
  const cache = new Map();

  const remember = (code, value, ttl) => {
    if (cache.size >= maxEntries) cache.delete(cache.keys().next().value); // oldest first
    cache.set(code, { value, expires: now() + ttl });
  };

  return async (input) => {
    const check = validateIfsc(input);
    if (!check.ok || !check.value) throw httpError(400, check.error || "Enter an IFSC.");
    const code = check.value;

    const cached = cache.get(code);
    if (cached && cached.expires > now()) {
      if (!cached.value) throw httpError(404, "No bank branch was found for this IFSC.");
      return { ...cached.value, cached: true };
    }

    if (!baseUrl || baseUrl === "off") {
      throw httpError(503, "IFSC lookup is turned off. Enter the bank and branch by hand.");
    }

    let response;
    try {
      response = await fetchImpl(`${baseUrl.replace(/\/$/, "")}/${code}`, {
        signal: AbortSignal.timeout(timeoutMs),
        headers: { Accept: "application/json" },
      });
    } catch {
      throw httpError(503, "IFSC lookup is unavailable right now. Enter the bank and branch by hand.");
    }

    if (response.status === 404) {
      remember(code, null, notFoundTtlMs);
      throw httpError(404, "No bank branch was found for this IFSC.");
    }

    if (!response.ok) {
      throw httpError(503, "IFSC lookup is unavailable right now. Enter the bank and branch by hand.");
    }

    let data;
    try {
      data = await response.json();
    } catch {
      throw httpError(503, "IFSC lookup returned an unexpected answer. Enter the bank and branch by hand.");
    }

    const value = {
      ifsc: code,
      bank: String(data.BANK || data.bank || "").trim(),
      branch: String(data.BRANCH || data.branch || "").trim(),
      city: String(data.CITY || data.city || "").trim(),
      state: String(data.STATE || data.state || "").trim(),
      micr: /^\d{9}$/.test(String(data.MICR || data.micr || "").trim()) ? String(data.MICR || data.micr).trim() : "",
    };

    remember(code, value, ttlMs);
    return { ...value, cached: false };
  };
};

export const lookupIfsc = createIfscLookup();
