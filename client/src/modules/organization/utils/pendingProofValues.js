// Values read from the registration proof in Basic info that belong to
// other sections (Legal & addresses, Tax & registrations). Basic info's
// Apply stores them here; the target section pre-fills its form from them
// when it opens and drops them once it is saved or cancelled.
//
// In-memory only (lost on reload) and keyed by company, so PAN and the
// like are never written to browser storage.
//   section: "legal" -> { legalName, incorporationDate, registeredAddress }
//            "tax"   -> { pan, tan }

const store = new Map(); // `${companyId}:${section}` -> values

const keyOf = (companyId, section) => `${companyId}:${section}`;

export const setPendingProofValues = (companyId, section, values) => {
  const entries = Object.entries(values).filter(([, value]) => value);
  if (entries.length === 0) return;
  const key = keyOf(companyId, section);
  store.set(key, { ...store.get(key), ...Object.fromEntries(entries) });
};

export const getPendingProofValues = (companyId, section) => store.get(keyOf(companyId, section)) || null;

export const clearPendingProofValues = (companyId, section) => {
  store.delete(keyOf(companyId, section));
};

// Ring drawn around fields that were just filled from the document.
export const FILLED_RING = "ring-2 ring-indigo-300 ring-offset-4 ring-offset-white";
