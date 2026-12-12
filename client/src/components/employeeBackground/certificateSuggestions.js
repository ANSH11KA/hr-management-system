// The certificate reader's suggestions and name check. Pure.
import { CERTIFICATE_FIELDS } from "../../modules/employees/ocr/certificateExtract.js";
import { compareNames } from "../../modules/employees/ocr/nameMatch.js";

const str = (value) => (value === null || value === undefined ? "" : String(value).trim());

// The suggestion rows for a read: ticked only when the value was read
// next to its label and doesn't replace something else already typed.
export const suggestionsFrom = (read, entry = {}) =>
  CERTIFICATE_FIELDS.filter(([key]) => read?.[key]?.value).map(([key, label]) => {
    const value = read[key].value;
    const current = str(entry[key]);
    const replaces = current && current.toLowerCase() !== value.toLowerCase() ? current : "";
    return { key, label, value, sure: read[key].sure, replaces, ticked: read[key].sure && !replaces };
  });

// The name on the certificate against the employee's:
//   { tone: "warn" | "info" | "", text }
export const nameCheck = (read, employeeName) => {
  const onCertificate = read?.name?.value || "";
  if (!str(employeeName)) return { tone: "info", text: onCertificate ? `Name on the certificate: ${onCertificate}. Enter the employee's name to compare.` : "" };
  if (!onCertificate) return { tone: "info", text: "No name could be read from the certificate to compare with the employee's." };
  return compareNames(onCertificate, employeeName).status === "match"
    ? { tone: "", text: `Name on the certificate matches: ${onCertificate}.` }
    : { tone: "warn", text: `The name on the certificate (${onCertificate}) doesn't match the employee's name (${employeeName}). Check that it is their certificate.` };
};
