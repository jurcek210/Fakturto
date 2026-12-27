import test from "node:test";
import assert from "node:assert/strict";
import { inspect, mergeOne } from "./merge.mjs";
import { evaluatePolicy } from "./policy.mjs";
import { IneligiblePr } from "./validate-pr.mjs";
import { publishReview } from "./repair-api.mjs";

const sha = "a".repeat(40);

test("agent-review requires its own issuer even for an identical Actions status", () => {
  const credentials = { REVIEW_TOKEN: "fixture", REVIEW_APP: "review-app" };
  let latest = {
    context: "agent-review",
    state: "success",
    description: "manual",
    creator: { login: "github-actions[bot]" },
  };
  let writes = 0;
  function request(args, body, token) {
    assert.equal(token, credentials.REVIEW_TOKEN);
    if (!args.includes("POST")) return [latest];
    writes++;
    latest = { ...JSON.parse(body), creator: { login: "review-app[bot]" } };
    return latest;
  }
  const publish = (env) =>
    publishReview("repos/o/r/", sha, "success", "manual", env, request);
  assert.throws(() => publish({}), /missing-review-issuer/);
  publish(credentials);
  assert.equal(writes, 1);
  publish(credentials);
  assert.equal(writes, 1);
});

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
    policy: { ...policy, issue, status: "validated", pr: { headRefOid: sha } },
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
  const statuses = [];
  const api = {
    verifyPlanning: () => ({ required: true }),
    pulls: () => [pr],
    snapshot: () => state,
    status: (...args) => statuses.push(args),
  };
  return { api, state, pr, statuses };
}
for (const type of ["Bug", "Task"])
  test("only small " + type + " merges on verified head", async () => {
    const { api, statuses } = fixture(type);
    const [target] = inspect(api, { publish: false });
    assert.deepEqual(statuses, []);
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
  test(
    "requires current human approval and remains manual: " + args.join(" "),
    () => {
      const { api, state, statuses } = fixture(...args);
      assert.deepEqual(inspect(api, { publish: true }), []);
      assert.equal(statuses[0][1], "failure");
      state.review.humanApproved = true;
      assert.deepEqual(inspect(api, { publish: true }), []);
      assert.deepEqual(statuses[1], [sha, "success", "manual"]);
    },
  );
}
test("changed planning requirements cannot reuse old CI", () => {
  const { api, state, statuses } = fixture("Feature");
  state.review.humanApproved = true;
  api.verifyPlanning = () => {
    throw new Error("missing-document");
  };
  assert.deepEqual(inspect(api, { publish: true }), []);
  assert.deepEqual(statuses[0], [sha, "failure", "planning-unverified"]);
});
test("paused even with approval", () => {
  const { api, statuses } = fixture("Bug", "small", ["agent:paused"]);
  assert.deepEqual(inspect(api, { publish: true }), []);
  assert.equal(statuses[0][1], "failure");
});
test("ordinary PR passes without agent classification or auto merge", () => {
  const { api, pr, statuses } = fixture();
  pr.user = { type: "User", id: 5 };
  api.snapshot = () => assert.fail();
  assert.deepEqual(inspect(api, { publish: true }), []);
  assert.deepEqual(statuses, [[sha, "success", "human-pr"]]);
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
    const [target] = inspect(f.api, { publish: false });
    change(f);
    await assert.rejects(
      mergeOne(f.api, target, () => assert.fail()),
      /stale-target|changed-eligibility/,
    );
  }
});
test("invalid classification revokes success on the same SHA", () => {
  const { api, statuses } = fixture();
  inspect(api, { publish: true });
  api.snapshot = () => {
    throw new IneligiblePr("invalid-size");
  };
  assert.deepEqual(inspect(api, { publish: true }), []);
  assert.deepEqual(
    statuses.map((s) => s[1]),
    ["success", "failure"],
  );
});
