// Immutable set of a dotted path: setIn(form, "personal.firstName", "A").
export const setIn = (source, path, value) => {
  const [head, ...rest] = path.split(".");
  if (rest.length === 0) return { ...source, [head]: value };
  return { ...source, [head]: setIn(source[head] || {}, rest.join("."), value) };
};
