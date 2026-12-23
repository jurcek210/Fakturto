import test from "node:test";
import assert from "node:assert/strict";
import { history, verifyPlanning } from "./planning.mjs";
import { checkPr } from "./check-pr.mjs";

const plan =
  "Issue: #31\n## Implementacija\nDodaj validacijo.\n## Strategija preverjanja\nPreizkusi napačen datum.";
const folder = "docs/specs/003-dates/";
const feature = {
  [folder + "spec.md"]:
    "Issue: #31\n## Obseg\nDatumi\n## Kriteriji sprejema\nZavrni neveljaven dan.",
  [folder + "plan.md"]: plan,
  [folder + "tasks.md"]: "Issue: #31\n## Naloge\n- [ ] Dodaj test.",
};
const task = { "docs/agent-plans/issue-31.md": plan };
const pr = { headRefOid: "c".repeat(40), baseRefOid: "a".repeat(40) };
const policy = {
  pr,
  issue: { number: 31 },
  size: "large",
  planning: "plan-and-verification",
  status: "validated",
  sensitivePaths: [],
};
const smallFeature = { ...policy, planning: "spec-plan-tasks", size: "small" };
function verify(input, prior, final = prior, base = {}) {
  return verifyPlanning(input, () => ({
    start: "base",
    commits: [
      { sha: "docs", parent: "base", paths: Object.keys(prior) },
      {
        sha: pr.headRefOid,
        parent: "docs",
        paths: ["src/file.ts", ...Object.keys(final)],
      },
    ],
    read: (sha, path) =>
      ({ base, docs: prior, [pr.headRefOid]: final })[sha][path] ?? null,
  }));
}
test("small change skips Git history", () => {
  assert.deepEqual(
    verifyPlanning({ planning: "limited-change" }, () => assert.fail()),
    { required: false },
  );
});
test("large change requires both plan and strategy", () => {
  assert.throws(() => verify(policy, {}), /missing-document/);
  assert.throws(
    () =>
      verify(policy, {
        "docs/agent-plans/issue-31.md": plan.split("## Strategija")[0],
      }),
    /missing-section/,
  );
  assert.equal(verify(policy, task).plannedAt, "docs");
});
test("plan must refer to the current issue", () => {
  assert.throws(
    () => verify({ ...policy, issue: { number: 32 } }, task),
    /missing-document/,
  );
  assert.throws(
    () => verify({ ...smallFeature, issue: { number: 32 } }, feature),
    /wrong-issue/,
  );
});
for (const path of Object.keys(feature)) {
  test("missing " + path, () => {
    const partial = { ...feature };
    delete partial[path];
    assert.throws(() => verify(smallFeature, partial), /missing-document/);
  });
}
test("complete small and detailed large feature", () => {
  assert.equal(verify(smallFeature, feature).documents.length, 3);
  const large = { ...smallFeature, size: "large" };
  assert.throws(() => verify(large, feature), /missing-section/);
  const detailed = { ...feature };
  detailed[folder + "spec.md"] += "\n## Robni primeri\nPrestopno leto";
  detailed[folder + "plan.md"] +=
    "\n## Arhitektura in ADR\nADR 0001\n## Odvisnosti\nPrisma\n## Tveganja\nČasovni pasovi";
  detailed[folder + "tasks.md"] +=
    "\n## Integracijski preizkusi\nPreveri odgovor API";
  assert.equal(verify(large, detailed).plannedAt, "docs");
});
test("same commit, deleted and inherited plans fail", () => {
  assert.throws(() => verify(policy, {}, task), /missing-document/);
  assert.throws(() => verify(policy, task, {}), /missing-document/);
  assert.throws(() => verify(policy, task, task, task), /preexisting-document/);
});
test("an earlier unrelated change is not hidden by later documents", () => {
  assert.throws(
    () => verify(policy, { ...task, "frontend/src/index.css": "code" }),
    /missing-document/,
  );
});
test("merge commits fail closed", () => {
  const run = (cmd) =>
    cmd === "merge-base"
      ? pr.baseRefOid
      : pr.headRefOid + " " + pr.baseRefOid + " " + "b".repeat(40);
  assert.throws(() => history(pr.baseRefOid, pr.headRefOid, run), /nonlinear/);
});
test("wrong head or base, paused PR and human PR", () => {
  const env = {
    PR: "31",
    EXPECTED_BASE: pr.baseRefOid,
    EXPECTED_HEAD: pr.headRefOid,
  };
  for (const field of ["EXPECTED_HEAD", "EXPECTED_BASE"]) {
    assert.throws(
      () => checkPr({ ...env, [field]: "old" }, () => policy),
      /stale/,
    );
  }
  assert.throws(
    () => checkPr(env, () => ({ ...policy, status: "paused" })),
    /paused/,
  );
  assert.equal(
    checkPr(
      env,
      () => ({ pr, status: "not-applicable", kind: "human" }),
      () => assert.fail(),
    ).status,
    "not-applicable",
  );
});
