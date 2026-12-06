// DD/MM/YYYY text <-> ISO YYYY-MM-DD for the date field. Pure, tested.

const realIso = (year, month, day) => {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
    : "";
};

// "2019-06-25" -> "25/06/2019"; anything else is returned as it is.
export const isoToText = (value) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? ""));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(value ?? "");
};

// What typing may leave: digits with slashes put in after the day and the
// month ("25062019" -> "25/06/2019"), at most 10 characters.
export const maskDateText = (typed) => {
  const digits = String(typed ?? "").replace(/\D/g, "").slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
};

// "25/06/2019" -> "2019-06-25"; "" when empty; the text itself when it
// isn't a complete real date (the form's validation then reports it).
export const textToIso = (text) => {
  const value = String(text ?? "").trim();
  if (!value) return "";
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
  return (m && realIso(+m[3], +m[2], +m[1])) || value;
};
