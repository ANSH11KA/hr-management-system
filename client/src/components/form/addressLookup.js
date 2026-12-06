// Filling an address from a PIN lookup. Pure, so the server tests run it.
//
// lookup (GET /organization/pincode/:pin):
//   { pin, country: "India", state, districts: [..], offices: [{ name, district }] }
//
// Rules:
//   - Country, State, District, Locality and City are filled only where
//     the field is fillable: empty, or filled by an earlier lookup and not
//     edited by hand since. A field the user typed in is never replaced.
//   - District: the PIN's only district; with several, the district of the
//     matched locality, else left for the user to pick.
//   - Locality: the only post office; with several, the one whose name
//     appears in address line 1/2 or the OCR address (whole words, any
//     case; the longest name wins when one contains another); otherwise
//     left for the user to pick (required).
//   - City defaults to the district.

export const ADDRESS_FIELD_ORDER = Object.freeze(["pin", "country", "state", "district", "locality", "city", "line1", "line2"]);

const words = (value) =>
  ` ${String(value || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim()} `;

// Offices of the lookup, limited to `district` when it is one of the PIN's.
export const officesFor = (lookup, district = "") => {
  const offices = lookup?.offices || [];
  const inDistrict = offices.filter((office) => office.district && words(office.district) === words(district));
  return inDistrict.length ? inDistrict : offices;
};

// The office whose name appears in one of `texts`, or null (no match, or
// two different names of the same length match).
export const matchOffice = (offices, texts = []) => {
  const haystacks = texts.filter(Boolean).map(words);
  const hits = offices.filter((office) => {
    const needle = words(office.name);
    return needle.trim() && haystacks.some((haystack) => haystack.includes(needle));
  });
  if (!hits.length) return null;
  const longest = Math.max(...hits.map((office) => words(office.name).length));
  const best = hits.filter((office) => words(office.name).length === longest);
  const names = new Set(best.map((office) => words(office.name)));
  return names.size === 1 ? best[0] : null;
};

// Which locality to use. Returns { value, district, needsChoice, options }.
export const chooseLocality = (lookup, { district = "", texts = [] } = {}) => {
  const offices = officesFor(lookup, district);
  const options = [...new Set(offices.map((office) => office.name))];
  if (offices.length === 1) return { value: offices[0].name, district: offices[0].district, needsChoice: false, options };
  const match = matchOffice(offices, texts);
  if (match) return { value: match.name, district: match.district, needsChoice: false, options };
  return { value: "", district: "", needsChoice: options.length > 1, options };
};

// The changes to make after a lookup.
//   current:  the address now ({ pin, country, state, district, locality, city, line1, line2 })
//   fillable: (field) => boolean
//   ocrAddress: the full address read from a document, if any
// Returns { patch, needsDistrict, needsLocality, districtOptions, localityOptions }.
export const planPinFill = ({ lookup, current = {}, fillable = () => true, ocrAddress = "" }) => {
  const patch = {};
  const set = (field, value) => {
    if (value && fillable(field) && current[field] !== value) patch[field] = value;
  };
  const districts = lookup?.districts || [];

  set("country", lookup.country || "India");
  set("state", lookup.state);

  // A district the user already gave (and that fits the PIN) narrows the offices.
  const keptDistrict = !fillable("district") && districts.some((d) => words(d) === words(current.district)) ? current.district : "";
  const locality = chooseLocality(lookup, { district: keptDistrict, texts: [current.line1, current.line2, ocrAddress] });

  const district = keptDistrict || (districts.length === 1 ? districts[0] : locality.district || "");
  set("district", district);
  if (fillable("locality")) set("locality", locality.value);
  set("city", district);

  const finalDistrict = patch.district ?? current.district ?? "";
  const finalLocality = patch.locality ?? current.locality ?? "";
  return {
    patch,
    districtOptions: districts,
    needsDistrict: districts.length > 1 && !finalDistrict,
    localityOptions: officesFor(lookup, finalDistrict).map((office) => office.name),
    needsLocality: !finalLocality && officesFor(lookup, finalDistrict).length > 1,
  };
};

// From the raw GET /organization/pincode/:pin body to the fill plan.
// null when there is nothing to fill: the directory isn't installed
// ({ available: false }) or the body isn't a lookup.
export const planFromResponse = ({ response, current = {}, fillable = () => true, ocrAddress = "" }) => {
  if (!response || response.available === false || !Array.isArray(response.offices)) return null;
  return planPinFill({ lookup: response, current, fillable, ocrAddress });
};

// ---------------------------------------------------------------------
// Locality combobox suggestions (GET /organization/pincode/:pin/localities):
//   [{ name, source: "post_office" | "saved" | "village" | "urban", district?, count? }]

export const LOCALITY_SOURCE_LABELS = Object.freeze({
  post_office: "Post office",
  saved: "Used before",
  village: "Village",
  urban: "Urban area",
});

// The suggestions to show before (or without) the localities endpoint:
// the lookup's post offices.
export const officeSuggestions = (lookup) =>
  (lookup?.offices || []).map((office) => ({ name: office.name, source: "post_office", district: office.district || "" }));

// Post offices in another of the PIN's districts are hidden once a
// district is chosen; other suggestions carry no district and stay.
export const suggestionsForDistrict = (suggestions, district) => {
  if (!words(district).trim()) return suggestions;
  const inDistrict = suggestions.filter((item) => item.source === "post_office" && words(item.district) === words(district));
  if (!inDistrict.length) return suggestions;
  return suggestions.filter((item) => item.source !== "post_office" || !item.district || words(item.district) === words(district));
};

// Type-to-filter, any case and punctuation. Names that start with the
// text come first, then names with a word starting with it, then the rest
// that contain it; each group keeps the suggestion order (post offices,
// saved, LGD places). Empty text: everything.
export const filterLocalities = (suggestions, query) => {
  const needle = words(query).trim();
  if (!needle) return suggestions;
  const groups = [[], [], []];
  for (const item of suggestions) {
    const name = words(item.name);
    if (name.startsWith(` ${needle}`)) groups[0].push(item);
    else if (name.includes(` ${needle}`)) groups[1].push(item);
    else if (name.includes(needle)) groups[2].push(item);
  }
  return groups.flat();
};

// Whether the locality must be picked for this address and lookup
// (several post offices and none chosen). Used by form validation.
export const localityRequired = (lookup, address = {}) =>
  Boolean(lookup) && lookup.pin === String(address.pin || "").trim() && officesFor(lookup, address.district).length > 1;

// City follows the district: when the district changes (picked from the
// PIN's districts, or typed), City takes the new district if it is empty,
// was filled automatically, or still equals the old district. A city the
// user typed is kept. Returns the new city, or null to leave it.
export const cityForDistrict = ({ city = "", previousDistrict = "", district = "", cityAuto = false }) => {
  if (!String(district).trim()) return null;
  const typed = String(city).trim();
  if (typed && !cityAuto && words(typed) !== words(previousDistrict)) return null;
  return words(typed) === words(district) ? null : district;
};

// Place fields: letters, spaces and . ' - ( ) & , only (no digits),
// blocked while typing and checked on save (shared rule: fieldRules "place").
export const PLACE_FIELDS = Object.freeze(["country", "state", "district", "locality", "city"]);
