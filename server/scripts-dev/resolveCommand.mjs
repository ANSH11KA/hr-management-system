import fs from "node:fs";
import path from "node:path";

// What to start, without a shell: a shell with an argument list isn't
// escaped (Node's DEP0190), and none is needed. "node" is this very Node
// executable; an installed package's command (nodemon) runs through its
// bin script with that Node, so Windows needs no .cmd wrapper.
// -> { file, args } or null for anything else.
export const resolveCommand = (name, rest, { dir, execPath = process.execPath }) => {
  if (name === "node") return { file: execPath, args: rest };
  if (!/^[a-z0-9][\w.-]*$/i.test(name)) return null;
  const packageFile = path.join(dir, "node_modules", name, "package.json");
  if (!fs.existsSync(packageFile)) return null;
  const pkg = JSON.parse(fs.readFileSync(packageFile, "utf8"));
  const bin = typeof pkg.bin === "string" ? pkg.bin : pkg.bin?.[name];
  return bin ? { file: execPath, args: [path.join(dir, "node_modules", name, bin), ...rest] } : null;
};
