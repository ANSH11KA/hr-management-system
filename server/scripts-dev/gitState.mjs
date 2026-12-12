import { execFileSync } from "node:child_process";

// For prod.mjs: which code is about to run on production. Production runs
// what is on origin/main, so a script from another branch (or with local
// edits) may not be the code that is live.

// Reads the state with git (no shell). Fetches origin/main first, so the
// comparison is current; if that fails (offline), compares with the last
// fetched copy and says so. Never throws: no git means { error }.
export const readGitState = (dir, git = (args) => execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 15000 }).trim()) => {
  try {
    const branch = git(["rev-parse", "--abbrev-ref", "HEAD"]);
    let fetched = true;
    try {
      git(["fetch", "--quiet", "origin", "main"]);
    } catch {
      fetched = false;
    }
    const head = git(["rev-parse", "HEAD"]);
    let mainHead = null;
    let ahead = 0;
    let behind = 0;
    try {
      mainHead = git(["rev-parse", "origin/main"]);
      [behind, ahead] = git(["rev-list", "--left-right", "--count", "origin/main...HEAD"]).split(/\s+/).map(Number);
    } catch {
      mainHead = null;
    }
    const dirty = git(["status", "--porcelain", "--untracked-files=no"]) !== "";
    return { branch, head, mainHead, ahead, behind, dirty, fetched };
  } catch {
    return { error: "not a git checkout, or git isn't installed" };
  }
};

// -> { ok, lines }: ok when HEAD is exactly origin/main with no local edits
// to tracked files. The lines are printed before the database name prompt.
export const describeGitState = (state) => {
  if (state.error) return { ok: false, lines: [`Code:     unknown (${state.error})`, "WARNING: can't tell whether this is the code on origin/main."] };
  const where = state.branch === "HEAD" ? `detached at ${state.head.slice(0, 7)}` : `branch ${state.branch} at ${state.head.slice(0, 7)}`;
  const lines = [`Code:     ${where}`];
  if (!state.mainHead) {
    lines.push("WARNING: origin/main not found; can't compare with the live code.");
    return { ok: false, lines };
  }
  const same = state.head === state.mainHead;
  const stale = state.fetched ? "" : " (fetch failed: compared with the last fetched origin/main)";
  if (same) lines.push(`          matches origin/main${stale}`);
  else {
    const diff = [state.ahead && `${state.ahead} commit(s) not on origin/main`, state.behind && `${state.behind} commit(s) of origin/main missing`].filter(Boolean).join(", ");
    lines.push(`WARNING: this is NOT origin/main (${diff})${stale}.`);
    lines.push("         Production runs origin/main. Check out main and pull, unless you mean to run this branch's code.");
  }
  if (state.dirty) lines.push("WARNING: tracked files have local changes that aren't on origin/main.");
  return { ok: same && !state.dirty, lines };
};
