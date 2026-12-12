// The education tabs' plain helpers (EducationTabs.jsx). Pure.
import { EDUCATION_TABS } from "../../shared/employeeBackground.js";

export const TABS = [...EDUCATION_TABS, { key: "certifications", label: "Certifications" }, { key: "resume", label: "Resume" }];

export const newUid = () => `e${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

const has = (value) => value !== null && value !== undefined && String(value).trim() !== "";
export const filledQualification = (q = {}) => ["course", "specialization", "institution", "boardOrUniversity", "passingYear", "marks", "rollNumber", "stream", "fromYear"].some((k) => has(q[k])) || Boolean(q.certificate);
export const filledCertification = (c = {}) => ["name", "issuedBy", "issueDate", "validUntil", "number"].some((k) => has(c[k])) || Boolean(c.file);

// The tab that holds a path ("education.3.course", "certifications.0.name").
export const tabOfPath = (background, path) => {
  const [list, n] = String(path || "").split(".");
  if (list === "certifications") return "certifications";
  if (list === "resume") return "resume";
  if (list !== "education" || n === undefined) return "";
  const level = background?.education?.[Number(n)]?.level;
  return EDUCATION_TABS.find((t) => t.level === level)?.key || "";
};
