import test from "node:test";
import assert from "node:assert/strict";
import { inspect, mergeOne } from "./merge.mjs";
import { evaluatePolicy } from "./policy.mjs";
import { IneligiblePr } from "./validate-pr.mjs";

const sha = "a".repeat(40);

function fixture(type = "Task", size = "small", labels = []) {
  const pr = {
    number: 31,
    head: { sha },
    user: { type: "Bot", id: 226033991, login: "pullfrog[bot]" },
  };
  const issue = { number: 30, type: { name: type }, labels: ["size:" + size] };
  const policy = evaluatePolicy({
    issue,
    ownerType: "Organization",
    typesAvailable: true,
    prLabels: labels,
    files: [{ filename: "frontend/src/invoices.ts", status: "modified" }],
    changedFiles: 1,
  });
  assert.equal(policy.valid, true, policy.reason);
  const state = {
    sha,
    ledger: [],
    policy: {
      ...policy,
      issue,
      prLabels: labels,
      status: "validated",
      pr: { headRefOid: sha },
    },
    review: {
      ai: "approved",
      failed: [],
      reviewPassed: true,
      humanApproved: false,
      active: false,
      unresolved: false,
      requested: false,
      frogRequested: false,
    },
  };
  const api = {
    pulls: () => [pr],
    snapshot: () => state,
  };
  return { api, state, pr };
}
for (const type of ["Bug", "Task"])
  test("only small " + type + " merges on verified head", async () => {
    const { api } = fixture(type);
    const [target] = inspect(api, {});
    const calls = [];
    await mergeOne(api, target, (...args) => calls.push(args));
    assert.deepEqual(calls, [[31, sha]]);
  });
for (const args of [
  ["Feature"],
  ["Task", "large"],
  ["Bug", "small", ["needs-human"]],
  ["Task", "small", ["sensitive"]],
]) {
  test("never auto-merge even with approval: " + args.join(" "), () => {
    const { api, state } = fixture(...args);
    assert.deepEqual(inspect(api, {}), []);

    state.review.humanApproved = true;
    assert.deepEqual(inspect(api, {}), []);
  });
}
test("paused even with approval", () => {
  const { api } = fixture("Bug", "small", ["agent:paused"]);
  assert.deepEqual(inspect(api, {}), []);
});
test("ordinary PR passes without agent classification or auto merge", () => {
  const { api, pr } = fixture();
  pr.user = { type: "User", id: 5 };
  api.snapshot = () => assert.fail();
  assert.deepEqual(inspect(api, {}), []);
});
test("revalidate SHA, policy, approvals and CI before submit", async () => {
  for (const change of [
    ({ pr }) => (pr.head.sha = "b".repeat(40)),
    ({ state }) => (state.policy.type = "bug"),
    ({ state }) => state.policy.issue.number++,
    ({ state }) => (state.policy.requiresHuman = true),
    ({ state }) => (state.policy.paused = true),
    ({ state }) => (state.review.reviewPassed = false),
    ({ state }) => (state.review.ai = "negative"),
    ({ state }) =>
      Object.assign(state.review, { unresolved: true, reviewPassed: false }),
    ({ state }) => (state.review.failed = null),
    ({ state }) => (state.review.failed = ["test"]),
    ({ state }) => state.ledger.push({ pending: true }),
  ]) {
    const f = fixture();
    const [target] = inspect(f.api, {});
    change(f);
    await assert.rejects(
      mergeOne(f.api, target, () => assert.fail()),
      /stale-target|changed-eligibility/,
    );
  }
});
test("invalid classification removes the candidate on the same SHA", () => {
  const { api } = fixture();
  assert.equal(inspect(api, {}).length, 1);
  api.snapshot = () => {
    throw new IneligiblePr("invalid-size");
  };
  assert.deepEqual(inspect(api, {}), []);
});
