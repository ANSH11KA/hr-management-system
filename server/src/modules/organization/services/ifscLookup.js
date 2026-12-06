import { validateIfsc } from "../utils/companyValidators.js";

// IFSC -> bank and branch, through a public directory (default: Razorpay's
// free IFSC API). Only the IFSC code (a public bank-branch identifier) is
// sent. Results are cached in memory; failures never block the user, who
// can type the bank and branch by hand.
//
// IFSC_LOOKUP_URL: base URL (GET <base>/<IFSC>), or "off" to disable.

const DAY = 24 * 60 * 60 * 1000;

// The dataset has no PIN field; the address usually ends with it.
export const branchPin = (address) => {
  const matches = String(address || "").match(/(?<!\d)[1-9]\d{2}\s?\d{3}(?!\d)/g);
  return matches ? matches[matches.length - 1].replace(/\s/g, "") : "";
};

// "Branch, address, city, district, state, PIN" without repeating a part
// the address already contains (case-insensitive).
export const composeBranchAddress = ({ branch = "", address = "", city = "", district = "", state = "" }) => {
  const base = String(address || "").replace(/\s+/g, " ").trim().replace(/[,\s]+$/, "");
  const lower = base.toLowerCase();
  const parts = [base];
  for (const part of [city, district, state]) {
    const value = String(part || "").trim();
    if (value && !lower.includes(value.toLowerCase()) && !parts.some((p) => p.toLowerCase() === value.toLowerCase())) parts.push(value);
  }
  const pin = branchPin(base);
  let result = parts.filter(Boolean).join(", ");
  // Keep the PIN last.
  if (pin && !result.endsWith(pin)) result = `${result.replace(new RegExp(`[,\\s-]*${pin}`), "")}, ${pin}`;
  if (!base && branch) result = [branch, ...parts.slice(1)].join(", ");
  return result.slice(0, 300);
};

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

    const field = (upper, lower) => String(data[upper] || data[lower] || "").trim();
    const address = field("ADDRESS", "address");
    const city = field("CITY", "city");
    const district = field("DISTRICT", "district");
    const state = field("STATE", "state");
    const value = {
      ifsc: code,
      bank: field("BANK", "bank"),
      // The bank's own code in the dataset (sub-member banks have IFSCs
      // under their sponsor's code).
      bankCode: /^[A-Z]{4}$/.test(field("BANKCODE", "bankCode")) ? field("BANKCODE", "bankCode") : "",
      branch: field("BRANCH", "branch"),
      address,
      city,
      district,
      state,
      pin: branchPin(address),
      branchAddress: composeBranchAddress({ branch: field("BRANCH", "branch"), address, city, district, state }),
      micr: /^\d{9}$/.test(field("MICR", "micr")) ? field("MICR", "micr") : "",
    };

    remember(code, value, ttlMs);
    return { ...value, cached: false };
  };
};

export const lookupIfsc = createIfscLookup();
