// Penny-drop provider hook (spec §4/04).
//
// No provider is wired up yet, so verification is manual ("Mark verified"
// by an approver). To add one (e.g. a bank or a verification API), replace
// verifyBankAccount with a call that returns:
//   { status: "verified" | "rejected", note?: string, nameAtBank?: string }
// or { status: "not_configured" } / { status: "error", note } to fall back
// to manual verification. It is called after an account change is approved
// with the decrypted account number; never log that number.

export const verifyBankAccount = async () => ({ status: "not_configured" });
