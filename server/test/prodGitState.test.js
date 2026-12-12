// scripts-dev/prod.mjs prints which code is about to run on production
// (gitState.mjs): the branch, whether it is origin/main, and a warning when
// it isn't, before it asks for the database name.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { describeGitState, readGitState } from "../scripts-dev/gitState.mjs";

const A = "a".repeat(40);
const B = "b".repeat(40);
const base = { branch: "main", head: A, mainHead: A, ahead: 0, behind: 0, dirty: false, fetched: true };
const text = (state) => describeGitState(state).lines.join("\n");

describe("describeGitState", () => {
  test("main, same as origin/main, no local edits: ok, no warning", () => {
    const out = describeGitState(base);
    assert.equal(out.ok, true);
    assert.match(out.lines.join("\n"), /branch main at aaaaaaa/);
    assert.match(out.lines.join("\n"), /matches origin\/main/);
    assert.doesNotMatch(out.lines.join("\n"), /WARNING/);
  });

  test("another branch ahead of origin/main: warning with the branch and counts", () => {
    const state = { ...base, branch: "celebrations", head: B, ahead: 4 };
    assert.equal(describeGitState(state).ok, false);
    assert.match(text(state), /branch celebrations at bbbbbbb/);
    assert.match(text(state), /WARNING: this is NOT origin\/main \(4 commit\(s\) not on origin\/main\)/);
    assert.match(text(state), /Production runs origin\/main/);
  });

  test("main behind origin/main (not pulled): warning", () => {
    const state = { ...base, head: B, behind: 2 };
    assert.equal(describeGitState(state).ok, false);
    assert.match(text(state), /2 commit\(s\) of origin\/main missing/);
  });

  test("a branch at the same commit as origin/main matches", () => {
    assert.equal(describeGitState({ ...base, branch: "celebrations" }).ok, true);
  });

  test("local edits, failed fetch, detached HEAD, no origin/main, no git", () => {
    assert.match(text({ ...base, dirty: true }), /WARNING: tracked files have local changes/);
    assert.equal(describeGitState({ ...base, dirty: true }).ok, false);
    assert.match(text({ ...base, fetched: false }), /fetch failed/);
    assert.match(text({ ...base, branch: "HEAD" }), /detached at aaaaaaa/);
    assert.equal(describeGitState({ ...base, mainHead: null }).ok, false);
    assert.match(text({ ...base, mainHead: null }), /WARNING: origin\/main not found/);
    assert.equal(describeGitState({ error: "x" }).ok, false);
    assert.match(text({ error: "x" }), /WARNING/);
  });
});

describe("readGitState", () => {
  const fakeGit = (answers, calls = []) => (args) => {
    calls.push(args.join(" "));
    const key = Object.keys(answers).find((k) => args.join(" ").startsWith(k));
    const value = answers[key];
    if (value instanceof Error) throw value;
    return value ?? "";
  };

  test("fetches origin/main, then compares HEAD with it", () => {
    const calls = [];
    const git = fakeGit({ "rev-parse --abbrev-ref": "celebrations", "fetch": "", "rev-parse HEAD": B, "rev-parse origin/main": A, "rev-list": "1\t4", "status": " M x.js" }, calls);
    assert.deepEqual(readGitState(".", git), { branch: "celebrations", head: B, mainHead: A, ahead: 4, behind: 1, dirty: true, fetched: true });
    assert.ok(calls.indexOf("fetch --quiet origin main") < calls.indexOf("rev-parse origin/main"), "fetched before comparing");
  });

  test("offline: compares with the last fetched copy", () => {
    const git = fakeGit({ "rev-parse --abbrev-ref": "main", "fetch": new Error("offline"), "rev-parse HEAD": A, "rev-parse origin/main": A, "rev-list": "0\t0", "status": "" });
    assert.equal(readGitState(".", git).fetched, false);
  });

  test("no git: an error, never a throw", () => {
    assert.ok(readGitState(".", () => { throw new Error("ENOENT"); }).error);
  });
});

test("prod.mjs prints the code state before asking for the database name", () => {
  const source = fs.readFileSync(new URL("../scripts-dev/prod.mjs", import.meta.url), "utf8");
  const shown = source.indexOf("describeGitState(readGitState(serverDir))");
  assert.ok(shown > 0, "prod.mjs uses gitState");
  assert.ok(shown < source.indexOf("Type the database name ("), "before the prompt");
});
