// PIN directory: turning Department of Posts rows into the compact file
// the lookup serves, and reading entries back. Pure (no I/O); used by
// scripts/buildPincodeData.js, services/pincodeService.js and the tests.
//
// File shape (server/src/data/pincodes.json[.gz]):
//   {
//     source: { name, publisher, url, resourceId, licence, datasetUpdated, builtAt, records, pins },
//     pins: {
//       "400093": { state: "Maharashtra", districts: ["Mumbai"], offices: [["Chakala Midc", 0], ...] }
//     }
//   }
// offices: [name, index into districts]. Most PINs have one district; a
// few span two, and the address form then shows a District choice.

export const PINCODE_SOURCE = Object.freeze({
  name: "All India Pincode Directory till last month",
  publisher: "Department of Posts, Ministry of Communications, Government of India",
  url: "https://www.data.gov.in/resource/all-india-pincode-directory-till-last-month",
  resourceId: "5c2f62fe-5afa-4119-a499-fec9d604d5bd",
  licence: "Government Open Data License - India (GODL), https://www.data.gov.in/Godl",
});

const SMALL_WORDS = new Set(["AND", "OF", "THE"]);

// "JAMMU AND KASHMIR" -> "Jammu and Kashmir"; keeps words in brackets
// and dotted initials readable ("N.S.C.B.I. AIRPORT" -> "N.S.C.B.I. Airport").
export const titleCase = (value) =>
  String(value || "")
    .trim()
    .replace(/\s+/g, " ")
    .split(" ")
    .map((word, index) => {
      const upper = word.toUpperCase();
      if (index > 0 && SMALL_WORDS.has(upper)) return upper.toLowerCase();
      if (/^([A-Z]\.)+[A-Z]?\.?$/i.test(word)) return upper; // initials
      return upper.charAt(0) + upper.slice(1).toLowerCase();
    })
    .join(" ")
    .replace(/(^|[(\-/])([a-z])/g, (match, lead, char) => lead + char.toUpperCase());

// "Kothimir B.O" -> "Kothimir"; "Andheri East S.O" -> "Andheri East";
// "Mumbai G.P.O." -> "Mumbai GPO" (the GPO is a real place name).
export const cleanOfficeName = (value) => {
  let name = String(value || "").trim().replace(/\s+/g, " ");
  name = name.replace(/\s*\(?\b(B\.?\s?O|S\.?\s?O|H\.?\s?O)\.?\)?\s*$/i, "");
  name = name.replace(/\bG\.?\s?P\.?\s?O\.?$/i, "GPO");
  return titleCase(name).replace(/\bGpo\b/, "GPO");
};

const valid = (value) => {
  const text = String(value ?? "").trim();
  return text && !/^(NA|N\/A|NULL|-)$/i.test(text) ? text : "";
};

// rows: objects with pincode, officename, district, statename (data.gov.in
// field names; case of the keys is ignored). Returns the file object.
// downloadedFrom: where the CSV came from when it wasn't data.gov.in
// itself, e.g. { url, note } for a republication of the same file.
export const buildPincodeIndex = (rows, { datasetUpdated = "", builtAt = new Date().toISOString(), downloadedFrom = null } = {}) => {
  const pins = new Map();
  let records = 0;

  for (const raw of rows) {
    const row = Object.fromEntries(Object.entries(raw).map(([key, value]) => [key.toLowerCase().trim(), value]));
    const pin = String(row.pincode ?? "").trim();
    if (!/^[1-9]\d{5}$/.test(pin)) continue;
    const office = cleanOfficeName(valid(row.officename));
    const district = titleCase(valid(row.district));
    const state = titleCase(valid(row.statename));
    if (!office) continue;
    records += 1;

    if (!pins.has(pin)) pins.set(pin, { states: new Map(), districts: [], offices: new Map() });
    const entry = pins.get(pin);
    if (state) entry.states.set(state, (entry.states.get(state) || 0) + 1);
    let districtIndex = entry.districts.indexOf(district);
    if (district && districtIndex === -1) {
      entry.districts.push(district);
      districtIndex = entry.districts.length - 1;
    }
    const key = office.toLowerCase();
    if (!entry.offices.has(key)) entry.offices.set(key, [office, Math.max(districtIndex, 0)]);
  }

  const out = {};
  for (const pin of [...pins.keys()].sort()) {
    const entry = pins.get(pin);
    // A PIN almost always lies in one state; take the most common.
    const state = [...entry.states.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "";
    out[pin] = {
      state,
      districts: entry.districts,
      offices: [...entry.offices.values()].sort((a, b) => a[0].localeCompare(b[0])),
    };
  }

  return {
    source: {
      ...PINCODE_SOURCE,
      ...(downloadedFrom ? { downloadedFrom } : {}),
      datasetUpdated,
      builtAt,
      records,
      pins: Object.keys(out).length,
    },
    pins: out,
  };
};

// ---------------------------------------------------------------------
// Optional LGD places: villages and urban areas from the Local Government
// Directory (lgdirectory.gov.in) "Pincode to Village Mapping" and
// "Pincode to Urban Mapping" downloads. Stored per PIN as
//   places: [["Badshahpur", "village"], ["Loni", "urban"], ...]
// and offered as extra Locality suggestions after the post offices.
// Column names differ between downloads, so they are found by pattern
// (header case, brackets and punctuation are ignored).

export const LGD_SOURCE = Object.freeze({
  name: "Local Government Directory: Pincode to Village / Urban Mapping",
  publisher: "Ministry of Panchayati Raj, Government of India",
  url: "https://lgdirectory.gov.in",
});

const headerKey = (key) => String(key).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const PIN_HEADER = /^(pin ?code|pin)( no| number)?$/;
const VILLAGE_HEADER = /^village name( in english)?$/;
const URBAN_HEADER = /^((urban )?local ?body|urban ?area|town|ward) name( in english)?$/;

// { pin, name, kind } column keys of an LGD file, or null.
export const lgdColumns = (headers) => {
  const keys = headers.map((header) => ({ header, key: headerKey(header) }));
  const pin = keys.find(({ key }) => PIN_HEADER.test(key));
  const village = keys.find(({ key }) => VILLAGE_HEADER.test(key));
  const urban = keys.find(({ key }) => URBAN_HEADER.test(key));
  const name = village || urban;
  if (!pin || !name) return null;
  return { pin: pin.header, name: name.header, kind: village ? "village" : "urban" };
};

// Adds LGD rows to a built index (from buildPincodeIndex). PINs the post
// office data doesn't have are skipped: without a state and district the
// lookup can't use them. Names already present as post offices, or twice,
// are kept once. Returns a new index; `file` is recorded in source.lgd.
export const addLgdPlaces = (index, rows, { file = "" } = {}) => {
  if (!rows.length) return index;
  const columns = lgdColumns(Object.keys(rows[0]));
  if (!columns) {
    throw new Error(
      `${file || "LGD file"}: no PIN and village/urban name columns found in ${Object.keys(rows[0]).join(", ")}`
    );
  }

  // pin -> { taken: Set of lower-case names, added: [[name, kind]] }
  const work = new Map();
  let places = 0;
  let skipped = 0;
  for (const row of rows) {
    const pin = String(row[columns.pin] ?? "").trim();
    const name = titleCase(valid(row[columns.name]));
    const entry = index.pins[pin];
    if (!name || !entry) {
      skipped += 1;
      continue;
    }
    if (!work.has(pin)) {
      work.set(pin, {
        taken: new Set([...entry.offices, ...(entry.places || [])].map(([existing]) => existing.toLowerCase())),
        added: [],
      });
    }
    const { taken, added } = work.get(pin);
    if (taken.has(name.toLowerCase())) continue;
    taken.add(name.toLowerCase());
    added.push([name, columns.kind]);
    places += 1;
  }

  const pins = { ...index.pins };
  for (const [pin, { added }] of work) {
    if (!added.length) continue;
    pins[pin] = { ...pins[pin], places: [...(pins[pin].places || []), ...added].sort((a, b) => a[0].localeCompare(b[0])) };
  }

  const lgd = [...(index.source.lgd || []), { ...LGD_SOURCE, file, kind: columns.kind, rows: rows.length, places, skipped }];
  return { ...index, source: { ...index.source, lgd }, pins };
};

// One file entry -> what the API returns.
export const expandPinEntry = (pin, entry) =>
  entry && {
    pin,
    country: "India",
    state: entry.state,
    districts: entry.districts,
    offices: entry.offices.map(([name, districtIndex]) => ({ name, district: entry.districts[districtIndex] || "" })),
  };

// Minimal CSV parser (quoted fields, commas and newlines inside quotes).
export const parseCsv = (text) => {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  const source = String(text).replace(/^﻿/, "");

  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[i + 1] === "\n") i += 1;
      row.push(field);
      if (row.some((value) => value !== "")) rows.push(row);
      row = [];
      field = "";
    } else field += char;
  }
  row.push(field);
  if (row.some((value) => value !== "")) rows.push(row);

  const [header = [], ...body] = rows;
  return body.map((values) => Object.fromEntries(header.map((key, index) => [key, values[index] ?? ""])));
};
