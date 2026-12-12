// Education certificates (marksheets, pass certificates, degrees) from OCR
// text: the candidate's name, course or degree, its level, specialisation,
// institution, board or university, year of passing, roll or registration
// number and marks. Pure.
//
// Each value comes with sure: true when it was read next to its label
// ("Roll No.", "Year of passing", "CGPA") or in a fixed phrase ("This is to
// certify that NAME", "the degree of X"); sure: false when it was guessed
// (the only 4-digit year on the page, a line that merely contains
// "University"). The page ticks only the sure ones and fills nothing until
// HR presses Fill.
//
// Certificates vary a great deal: school boards (CBSE, state boards),
// universities, autonomous institutes, ITIs. Nothing here is specific to
// one issuer.

import { QUALIFICATION_LEVELS } from "../../../shared/employeeBackground.js";

const lines = (text) =>
  String(text || "")
    .split(/\r?\n/)
    .map((line) => line.replace(/[|_~`]+/g, " ").replace(/\s+/g, " ").trim())
    .filter(Boolean);

const titleCase = (value) =>
  String(value || "")
    .toLowerCase()
    .replace(/\b([a-z])/g, (m) => m.toUpperCase())
    .replace(/\b(Of|And|In|For|The|With)\b/g, (m) => m.toLowerCase())
    .replace(/^([a-z])/, (m) => m.toUpperCase());

// Upper-case lines (most certificates) read better in title case; mixed
// case is kept.
const tidy = (value) => {
  const v = String(value || "").replace(/\s+/g, " ").replace(/^[\s:.,-]+|[\s:.,;-]+$/g, "").trim();
  return v === v.toUpperCase() ? titleCase(v) : v;
};

const sure = (value, isSure) => (value ? { value, sure: Boolean(isSure) } : null);

// --------------------------------------------------
// Level from the course name
// --------------------------------------------------

const LEVEL_PATTERNS = [
  ["Post Doctorate", /\bPOST[\s-]?DOCTOR(AL|ATE)\b/i],
  ["Doctorate", /\bDOCTOR OF PHILOSOPHY\b|\bPH\.?\s?D\b|\bDOCTORATE\b|\bD\.?\s?LITT\b/i],
  ["Post Graduate", /\bMASTER(S)? OF\b|\bM\.?\s?(TECH|SC|COM|A|E|PHIL|CA|BA|ED)\b\.?|\bMBA\b|\bMCA\b|\bPOST[\s-]?GRADUATE\b|\bPGDM\b|\bPG DIPLOMA\b/i],
  ["Graduate", /\bBACHELOR(S)? OF\b|\bB\.?\s?(TECH|SC|COM|A|E|BA|CA|ED|PHARM|ARCH)\b\.?|\bBBA\b|\bBCA\b|\bMBBS\b|\bLL\.?B\b|\bGRADUATE\b/i],
  ["Vocational Education", /\bI\.?T\.?I\b|\bINDUSTRIAL TRAINING\b|\bVOCATIONAL\b|\bPOLYTECHNIC\b|\bDIPLOMA IN\b|\bCRAFTSMEN\b|\bNCVT\b|\bSCVT\b/i],
  ["Higher Education", /\bSENIOR SCHOOL\b|\bSENIOR SECONDARY\b|\bHIGHER SECONDARY\b|\bINTERMEDIATE\b|\bH\.?S\.?C\b|\bCLASS\s*(XII|12)\b|\b12TH\b|\bPRE[\s-]?UNIVERSITY\b|\bPUC\b/i],
  ["Secondary Education", /\bSECONDARY SCHOOL\b|\bSECONDARY EXAMINATION\b|\bMATRICULATION\b|\bHIGH SCHOOL\b|\bS\.?S\.?L?\.?C\b|\bCLASS\s*(X|10)\b|\b10TH\b/i],
];

export const levelFromText = (value) => LEVEL_PATTERNS.find(([, rx]) => rx.test(String(value || "")))?.[0] || "";

// --------------------------------------------------
// Fields
// --------------------------------------------------

const ROLL = /\b(?:ROLL|REG(?:ISTRATION|N|D)?|ENROL(?:L)?MENT|SEAT|CANDIDATE|EXAM(?:INATION)?|INDEX|PRN|USN|HALL\s*TICKET)\.?\s*(?:NO|NUMBER|NUM|CODE|ID)?\.?\s*[:#.-]?\s*([A-Z0-9][A-Z0-9/-]{3,29})\b/i;

export const findRollNumber = (text) => {
  for (const line of lines(text)) {
    const m = ROLL.exec(line);
    if (!m) continue;
    const value = m[1].toUpperCase().replace(/[/-]+$/, "");
    if (/\d/.test(value) && !/^(19|20)\d{2}$/.test(value)) return sure(value, true);
  }
  return null;
};

const CURRENT_YEAR = new Date().getFullYear();
const plausibleYear = (y) => y >= 1950 && y <= CURRENT_YEAR;
const YEAR_LABEL = /\b(?:YEAR OF PASSING|PASSING YEAR|YEAR OF EXAMINATION|PASSED IN|EXAMINATION HELD IN|HELD IN|SESSION|YEAR|IN THE YEAR|DURING)\b[^0-9]{0,25}((?:19|20)\d{2})(?:\s*[-–]\s*((?:19|20)?\d{2}))?/i;

export const findYear = (text) => {
  const all = lines(text);
  for (const line of all) {
    const m = YEAR_LABEL.exec(line);
    if (!m) continue;
    // A session "2014-2016" or "2015-16": the later year.
    let y = Number(m[1]);
    if (m[2]) y = Number(m[2].length === 2 ? m[1].slice(0, 2) + m[2] : m[2]);
    if (plausibleYear(y)) return sure(String(y), true);
  }
  // A month and year ("MARCH 2016"), as examinations are named.
  const month = /\b(JAN(?:UARY)?|FEB(?:RUARY)?|MAR(?:CH)?|APR(?:IL)?|MAY|JUNE?|JULY?|AUG(?:UST)?|SEP(?:TEMBER)?|OCT(?:OBER)?|NOV(?:EMBER)?|DEC(?:EMBER)?)[,.\s]+((?:19|20)\d{2})\b/i;
  const months = all.map((line) => month.exec(line)).filter(Boolean).map((m) => Number(m[2])).filter(plausibleYear);
  if (months.length) return sure(String(months[0]), new Set(months).size === 1);
  const years = [...new Set(all.flatMap((line) => (line.match(/\b(?:19|20)\d{2}\b/g) || []).map(Number)).filter(plausibleYear))];
  return years.length ? sure(String(Math.max(...years)), false) : null;
};

const asMarks = (value, type) => {
  const n = Number(String(value).replace(",", "."));
  if (!Number.isFinite(n)) return null;
  if (type === "cgpa" ? n < 0 || n > 10 : n < 0 || n > 100) return null;
  return String(Math.round(n * 100) / 100);
};

export const findMarks = (text) => {
  const all = lines(text);
  for (const line of all) {
    const m = /\b(?:C\.?G\.?P\.?A|CPI|O\.?G\.?P\.?A|GPA|SGPA|GRADE POINT AVERAGE)\b[^0-9]{0,20}(\d{1,2}(?:[.,]\d{1,2})?)(?:\s*\/\s*10(?:\.0+)?)?/i.exec(line);
    const v = m && asMarks(m[1], "cgpa");
    if (v) return { marks: sure(v, true), marksType: "cgpa" };
  }
  for (const line of all) {
    const m = /\b(?:PERCENTAGE|PERCENT|AGGREGATE\s*%|MARKS\s*%)[^0-9]{0,20}(\d{1,3}(?:[.,]\d{1,2})?)\s*%?/i.exec(line) || /(\d{1,3}(?:[.,]\d{1,2})?)\s*%/.exec(line);
    const v = m && asMarks(m[1], "percentage");
    if (v) return { marks: sure(v, /PERCENT|%/i.test(line)), marksType: "percentage" };
  }
  // "Total 412 / 500", "Grand Total: 412 out of 500": a percentage worked
  // out, never sure (subjects may be left out of the total).
  for (const line of all) {
    const m = /\b(?:GRAND\s+TOTAL|TOTAL(?:\s+MARKS)?(?:\s+OBTAINED)?|AGGREGATE)\b[^0-9]{0,20}(\d{2,4})\s*(?:\/|OUT OF|OF)\s*(\d{2,4})/i.exec(line);
    if (!m) continue;
    const [got, max] = [Number(m[1]), Number(m[2])];
    if (max >= 100 && got <= max) return { marks: sure(String(Math.round((got / max) * 10000) / 100), false), marksType: "percentage" };
  }
  return { marks: null, marksType: "" };
};

const NAME_STOP = /\b(S\/O|D\/O|W\/O|SON|DAUGHTER|WIFE|CHILD|BEARING|ROLL|REG|HAS|WHO|FOR|WITH|IN|OF|ENROL)\b.*$/i;
const nameOnly = (value) => {
  const v = String(value || "")
    .replace(NAME_STOP, "")
    .replace(/^(MR|MRS|MS|MISS|KUMARI|SHRI|SMT|KU)\.?\s+/i, "")
    .replace(/[^A-Za-z .']/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return /^[A-Za-z][A-Za-z .']{2,60}$/.test(v) && v.split(" ").length <= 5 ? titleCase(v) : "";
};

export const findName = (text) => {
  const all = lines(text);
  const joined = all.join(" ");
  const phrase = /\b(?:CERTIFY THAT|CERTIFIED THAT|CONFERRED (?:UP)?ON|AWARDED TO|PRESENTED TO|GRANTED TO)\s+(?:MR\.?|MS\.?|MRS\.?|MISS|KUMARI|SHRI|SMT\.?)?\s*([A-Za-z .']{3,60}?)(?=\s+(?:S\/O|D\/O|W\/O|SON|DAUGHTER|WIFE|BEARING|ROLL|HAS|WHO|OF|,)|[,.]|$)/i.exec(joined);
  if (phrase) {
    const v = nameOnly(phrase[1]);
    if (v) return sure(v, true);
  }
  for (let i = 0; i < all.length; i += 1) {
    const m = /\b(?:NAME OF (?:THE )?(?:CANDIDATE|STUDENT)|CANDIDATE'?S? NAME|STUDENT'?S? NAME|NAME)\b\s*[:-]?\s*(.*)$/i.exec(all[i]);
    if (!m || /FATHER|MOTHER|GUARDIAN|SCHOOL|COLLEGE|INSTITUTE|UNIVERSITY|BOARD|COURSE|EXAM/i.test(all[i].slice(0, m.index + 20))) continue;
    const v = nameOnly(m[1]) || nameOnly(all[i + 1]);
    if (v) return sure(v, true);
  }
  return null;
};

const COURSE_PHRASES = [
  /\b(?:DEGREE OF|DIPLOMA OF|DIPLOMA IN|CERTIFICATE IN)\s+([A-Za-z .()&]{4,80}?)(?=\s+(?:IN|WITH|FROM|AT|DURING|HELD|EXAMINATION|IN THE YEAR|AND)\b|[,.]|$)/i,
  /\b((?:BACHELOR|MASTER)S? OF [A-Za-z .&]{3,60}?|DOCTOR OF PHILOSOPHY)(?=\s+(?:IN|WITH|FROM|AT|DURING|HELD|EXAMINATION|AND)\b|[,.]|$)/i,
  /\b((?:ALL INDIA )?(?:SENIOR )?(?:SECONDARY|HIGHER SECONDARY|SECONDARY SCHOOL|SENIOR SCHOOL|HIGH SCHOOL|MATRICULATION|INTERMEDIATE)(?: SCHOOL)? (?:CERTIFICATE )?(?:EXAMINATION|CERTIFICATE)|CRAFTSMEN TRAINING SCHEME|NATIONAL TRADE CERTIFICATE)\b/i,
];
const COURSE_LABEL = /\b(?:COURSE|PROGRAMME|PROGRAM|DEGREE|EXAMINATION|QUALIFICATION|TRADE)\b\s*[:-]\s*(.{3,80})$/i;

export const findCourse = (text) => {
  const all = lines(text);
  for (const line of all) {
    const m = COURSE_LABEL.exec(line);
    if (m && !/\b(?:NO|NUMBER|YEAR|DATE|CENTRE|CENTER)\b/i.test(line.slice(0, m.index + 12))) return sure(tidy(m[1]).slice(0, 100), true);
  }
  const joined = all.join(" ");
  for (const rx of COURSE_PHRASES) {
    const m = rx.exec(joined);
    if (m) return sure(tidy(m[1]).slice(0, 100), true);
  }
  // A short form on a line of its own ("B.TECH", "M.B.A.").
  const short = all.find((line) => /^(?:B|M)\.?\s?(?:TECH|SC|COM|A|E|BA|CA|ED)\.?(?:\s*\(.{2,40}\))?$|^M\.?B\.?A\.?$|^B\.?B\.?A\.?$|^PH\.?\s?D\.?$/i.test(line));
  return short ? sure(short.replace(/\s+/g, ""), false) : null;
};

export const findSpecialisation = (text) => {
  const all = lines(text);
  for (const line of all) {
    const m = /\b(?:SPECIALI[SZ]ATION|BRANCH|DISCIPLINE|MAJOR|STREAM|SUBJECT GROUP)\b\s*(?:IN)?\s*[:-]?\s*([A-Za-z .&()]{3,80}?)(?=\s+(?:NAME|CENTRE|CENTER|ROLL|SEAT|SCHOOL|COLLEGE|INSTITUTE|YEAR|SESSION|RESULT)\b|$)/i.exec(line);
    if (m) return sure(tidy(m[1]).slice(0, 100), true);
  }
  const joined = all.join(" ");
  const m = /\b(?:BACHELOR|MASTER|DIPLOMA|DEGREE)\b[A-Za-z .]{0,40}?\b(?:IN|WITH)\s+([A-Z][A-Za-z .&]{3,60}?)(?=\s+(?:FROM|AT|DURING|HELD|WITH|IN THE|IN FIRST|IN SECOND|FIRST|SECOND|THIRD|DIVISION|CLASS)\b|[,.]|$)/i.exec(joined);
  if (m && !/\bYEAR\b|\bDIVISION\b|\bCLASS\b/i.test(m[1])) return sure(tidy(m[1]).slice(0, 100), true);
  return null;
};

const BOARD = /\b(BOARD OF [A-Z][A-Za-z .&,()-]{4,80}|[A-Z][A-Za-z .&()-]{2,60} BOARD OF [A-Za-z .&()-]{4,60}|CENTRAL BOARD OF SECONDARY EDUCATION|COUNCIL FOR THE INDIAN SCHOOL CERTIFICATE EXAMINATIONS|NATIONAL INSTITUTE OF OPEN SCHOOLING|NATIONAL COUNCIL FOR VOCATIONAL TRAINING|[A-Z][A-Za-z .&()-]{2,60} COUNCIL OF [A-Za-z .&()-]{4,60})/;
const UNIVERSITY = /([A-Z][A-Za-z .&,()'-]{1,70}\bUNIVERSITY\b(?:\s+OF\s+[A-Za-z .&()-]{3,50})?|\bUNIVERSITY OF [A-Za-z .&()-]{3,60}|[A-Z][A-Za-z .&()'-]{2,70} VISHWAVIDYALAYA|[A-Z][A-Za-z .&()'-]{2,70} VIDYAPEETH)/i;
const INSTITUTION = /([A-Z][A-Za-z .&,()'-]{2,90}\b(?:COLLEGE|INSTITUTE|SCHOOL|VIDYALAYA|ACADEMY|POLYTECHNIC|I\.?T\.?I\.?|INDUSTRIAL TRAINING INSTITUTE)\b(?:\s+OF\s+[A-Za-z .&()-]{3,60})?(?:,\s*[A-Za-z ]{3,30})?)/i;

const NOT_ISSUER = /\b(CERTIFY|CERTIFIED|AWARDED|CONFERRED|EXAMINATION|PASSED|STUDENT OF|CANDIDATE|MARKS|STATEMENT|RESULT)\b/i;
// Before the name: OCR noise from a logo or seal ("o SOUTHGATE
// UNIVERSITY", "© ") and a leading "The / of / from".
const cleanIssuer = (value) =>
  tidy(
    String(value || "")
      .replace(/^(?:[^A-Za-z]+|[a-z]{1,2}\b)\s*/, "")
      .replace(/^(?:THE|OF|FROM|AT|BY)\s+/i, "")
      .replace(/\s+(?:HAS|IS|WAS|IN|FOR)$/i, "")
  ).slice(0, 200);
// A name broken over two lines by the layout: "LAKEVIEW JUNIOR" then
// "COLLEGE".
const INSTITUTION_WORD = /^(?:COLLEGE|SCHOOL|INSTITUTE|VIDYALAYA|ACADEMY|POLYTECHNIC|UNIVERSITY)(?:\s+OF\s+[A-Za-z ]{3,40})?(?:,\s*[A-Za-z ]{3,30})?$/i;
const withContinuation = (value, next) => (!INSTITUTION_WORD.test(value.split(/\s+/).pop() || "") && INSTITUTION_WORD.test(String(next || "").trim()) ? `${value} ${next.trim()}` : value);

export const findBoard = (text) => {
  for (const line of lines(text)) {
    if (NOT_ISSUER.test(line)) continue;
    const board = BOARD.exec(line);
    if (board) return sure(cleanIssuer(board[1]), true);
    const uni = UNIVERSITY.exec(line);
    if (uni) return sure(cleanIssuer(uni[1]), true);
  }
  return null;
};

export const findInstitution = (text, board) => {
  const all = lines(text);
  for (const [i, line] of all.entries()) {
    const m = /\b(?:NAME OF (?:THE )?(?:SCHOOL|COLLEGE|INSTITUTE|INSTITUTION)|SCHOOL|COLLEGE|INSTITUTE|INSTITUTION)\b\s*[:-]\s*([A-Za-z].{2,120})$/i.exec(line);
    if (m) return sure(cleanIssuer(withContinuation(m[1], all[i + 1])), true);
  }
  const joined = all.join(" ");
  const studentOf = /\b(?:STUDENT OF|STUDIED AT|FROM|AT)\s+((?:THE\s+)?[A-Z][A-Za-z .&()'-]{2,90}\b(?:COLLEGE|INSTITUTE|SCHOOL|VIDYALAYA|ACADEMY|POLYTECHNIC)\b(?:\s+OF\s+[A-Za-z .&()-]{3,40}?)?)(?=[,.]|\s+(?:IN|HAS|DURING|AND|WITH)\b|$)/i.exec(joined);
  if (studentOf) return sure(cleanIssuer(studentOf[1]), true);
  for (const line of all) {
    if (NOT_ISSUER.test(line)) continue;
    const m = INSTITUTION.exec(line);
    if (m && !BOARD.test(line)) return sure(cleanIssuer(m[1]), false);
  }
  // A university degree with no college named: the university awarded it.
  return board && /UNIVERSITY|VISHWAVIDYALAYA|VIDYAPEETH|INSTITUTE/i.test(board.value) ? sure(board.value, false) : null;
};

// --------------------------------------------------
// All of it
// --------------------------------------------------

// { name, course, level, specialization, institution, boardOrUniversity,
//   passingYear, rollNumber, marks, marksType } each { value, sure } or
// null (marksType a plain string).
export const extractCertificateFields = (text) => {
  const course = findCourse(text);
  const board = findBoard(text);
  const { marks, marksType } = findMarks(text);
  const levelGuess = levelFromText(course?.value) || levelFromText(text);
  return {
    name: findName(text),
    course,
    level: levelGuess && QUALIFICATION_LEVELS.includes(levelGuess) ? sure(levelGuess, Boolean(course?.sure && levelFromText(course.value))) : null,
    specialization: findSpecialisation(text),
    institution: findInstitution(text, board),
    boardOrUniversity: board,
    passingYear: findYear(text),
    rollNumber: findRollNumber(text),
    marks,
    marksType,
  };
};

// The form fields a read can fill, in order, with their labels.
export const CERTIFICATE_FIELDS = Object.freeze([
  ["level", "Level"],
  ["course", "Course or degree"],
  ["specialization", "Specialisation"],
  ["institution", "Institution"],
  ["boardOrUniversity", "Board or university"],
  ["passingYear", "Year of passing"],
  ["rollNumber", "Roll or registration number"],
  ["marks", "Marks"],
]);
