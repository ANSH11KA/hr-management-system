// The certificate reader's suggestions and name check. Pure.
import { CERTIFICATE_FIELDS } from "../../modules/employees/ocr/certificateExtract.js";
import { compareNames } from "../../modules/employees/ocr/nameMatch.js";
import { levelLabel } from "../../shared/employeeBackground.js";

const str = (value) => (value === null || value === undefined ? "" : String(value).trim());

// The suggestion rows for a read: ticked only when the value was read
// next to its label and doesn't replace something else already typed.
// fields: the open tab's [key, label] (employeeBackground.js
// fieldsForLevel): only those are suggested, under the tab's labels; the
// level is the tab's, so it is never suggested then.
export const suggestionsFrom = (read, entry = {}, fields = null) =>
  (fields ? fields.filter(([key]) => key !== "marksType" && CERTIFICATE_FIELDS.some(([k]) => k === key)) : CERTIFICATE_FIELDS).filter(([key]) => read?.[key]?.value).map(([key, label]) => {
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

// When the certificate looks like another level than the open tab's:
// a note to check the tab (nothing is moved).
export const levelNote = (read, level) => {
  const guessed = read?.level?.value || "";
  if (!guessed || !level || guessed === level) return "";
  return `This looks like a ${levelLabel(guessed)} certificate, and it is on the ${levelLabel(level)} tab. Check that it is on the right tab.`;
};
