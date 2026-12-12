// The education tabs' plain helpers (EducationTabs.jsx). Pure.
import { EDUCATION_TABS, fieldsForLevel, levelLabel } from "../../shared/employeeBackground.js";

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

// An entry's title in the read-only view. High School and Intermediate
// have no course field (the level's name is stored as the course), so
// their title is the school, not the level again under its heading.
export const titleOf = (q = {}) => {
  const text = (v) => (v === null || v === undefined ? "" : String(v).trim());
  const hasCourse = fieldsForLevel(q.level).some(([k]) => k === "course");
  if (!hasCourse && EDUCATION_TABS.some((t) => t.level === q.level)) return { title: text(q.institution) || levelLabel(q.level), institutionInTitle: Boolean(text(q.institution)) };
  return { title: text(q.course) || levelLabel(q.level) || "Qualification", institutionInTitle: false };
};
