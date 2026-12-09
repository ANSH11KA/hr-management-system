// Request body checks that apply to every JSON route (app.js, after
// express.json).

// Express 5 leaves req.body undefined when a request has no body, so a
// handler that reads req.body.x answered 500 instead of its own 400.
// An empty object restores the Express 4 behaviour every handler expects.
export const defaultBody = (req, _res, next) => {
  if (req.body === undefined) req.body = {};
  next();
};

const MAX_DEPTH = 20;

// The first key starting with "$" (a MongoDB operator such as $ne, $gt or
// $where), anywhere in a value, as a dotted path; null if there is none.
export const operatorKeyIn = (value, path = "", depth = 0) => {
  if (value === null || typeof value !== "object" || depth > MAX_DEPTH) return null;
  for (const [key, child] of Object.entries(value)) {
    const here = path ? `${path}.${key}` : key;
    if (key.startsWith("$")) return here;
    const found = operatorKeyIn(child, here, depth + 1);
    if (found) return found;
  }
  return null;
};

// No form sends a key starting with "$". A body that does is an attempt to
// slip a query operator into a filter (e.g. { "email": { "$ne": null } }),
// so it is refused before any handler sees it. Defence in depth: handlers
// validate their fields as well.
export const rejectOperatorKeys = (req, res, next) => {
  const key = operatorKeyIn(req.body);
  if (key) return res.status(400).json({ message: `Field names can't start with "$" (${key}).` });
  next();
};
