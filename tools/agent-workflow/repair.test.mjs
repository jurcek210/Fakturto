import test from "node:test";
import assert from "node:assert/strict";
import { assessment, evidence, humanReviews } from "./review.mjs";
import { manual, control, decide } from "./repair.mjs";
import { Worker } from "node:worker_threads";
import { claim, consume, readLedger } from "./repair-api.mjs";

const sha = "a".repeat(40),
  other = "b".repeat(40),
  repo = "jurcek210/Fakturto";

test("two automatic slots survive head changes and a pause between claim and launch", () => {
  const ledger = [];
  let head = sha,
    paused = false,
    escalated = false;
  const api = {
    snapshot: () => ({
      ...snapshot,
      sha: head,
      ledger,
      policy: { ...policy, paused, pr: { ...policy.pr, headRefOid: head } },
    }),
    claim: (number, slot, value, runId, issue) =>
      ledger.push({ number, slot, issue, sha: value, runId, pending: true }),
    consume: (entry) => {
      entry.consumed = true;
    },
    escalate: () => {
      escalated = true;
    },
  };
  const act = (mode, id, expected = head) =>
    control(api, 31, {
      mode,
      runId: id,
      issue: 26,
      expected,
      enabled: true,
      slot: ledger.length,
    }).decision;
  assert.equal(act("reserve", 101), "reserved");
  assert.equal(act("launch", 101), "launch");
  ledger[0].pending = false;
  head = other;
  assert.equal(act("reserve", 102, sha), "stale");
  assert.equal(act("reserve", 102), "reserved");
  paused = true;
  assert.equal(act("launch", 102), "stopped");
  paused = false;
  ledger[1].pending = false;
  head = "c".repeat(40);
  assert.equal(act("preview", 103), "escalate");
  assert.equal(escalated, false);
  assert.equal(act("reserve", 103), "escalate");
  assert.ok(escalated);
  assert.equal(ledger.length, 2);
});
const actor = { type: "Bot", login: "pullfrog[bot]", id: 226033991 };
const source = {
  id: 123,
  repository: { full_name: repo },
  workflow_id: 462826624,
  run_attempt: 1,
  status: "completed",
  created_at: "2026-12-26T15:26:59Z",
  run_started_at: "2026-12-26T15:26:59Z",
  updated_at: "2026-12-26T15:28:43Z",
  actor,
  triggering_actor: actor,
  event: "workflow_dispatch",
  path: ".github/workflows/pullfrog.yml",
  head_branch: "main",
  display_title: "Review new commits on #27 [123ab]",
  conclusion: "success",
};
const approval = {
  id: 999,
  check_suite: { id: 444 },
  pull_requests: [{ number: 27, head: { sha } }],
  started_at: "2026-12-26T15:28:38Z",
  completed_at: "2026-12-26T15:28:38Z",
  head_sha: sha,
  app: { id: 1768019 },
  name: "pullfrog-approval",
  status: "completed",
  conclusion: "success",
  details_url: "https://github.com/" + repo + "/actions/runs/123",
};
const task = {
  ...approval,
  id: 998,
  name: "pullfrog",
  started_at: "2026-12-26T15:26:58Z",
  completed_at: "2026-12-26T15:28:37Z",
};
const submitted = {
  id: 1234,
  user: actor,
  commit_id: sha,
  state: "COMMENTED",
  submitted_at: "2026-12-26T15:28:20Z",
  pull_request_url: "https://api.github.com/repos/" + repo + "/pulls/27",
};
const policy = {
  pr: { author: { databaseId: actor.id }, headRefOid: sha },
  status: "validated",
  issue: { number: 26, labels: [] },
  prLabels: [],
  sensitivePaths: [],
  requiresHuman: true,
};
const human = {
  user: { id: 77, type: "User", login: "owner" },
  state: "APPROVED",
  commit_id: sha,
};
function input() {
  const ci = [
    "agent-policy-tests",
    "lint",
    "build",
    "test",
    "megalinter",
    "e2e",
    "agent-policy",
  ].map((name) => ({ ...approval, app: { id: 15368 }, name }));
  return {
    repo,
    number: 27,
    sha,
    policy,
    checks: [approval, task, ...ci],
    suite: () => ({
      id: 444,
      app: { id: 1768019 },
      head_sha: sha,
      created_at: "2026-12-26T15:22:12Z",
    }),
    reviews: [human, submitted],
    threads: [],
    canWrite: () => true,
    run: (c) =>
      c.name === "pullfrog-approval"
        ? source
        : {
            event: "pull_request",
            path:
              ".github/workflows/" +
              (c.name === "agent-policy" ? "agent-policy" : "ci-cd") +
              ".yml",
            head_sha: sha,
            status: "completed",
            pull_requests: [{ number: 27, head: { sha } }],
          },
  };
}
test("approval requires independent review on exact PR, App and SHA", () => {
  assert.equal(evidence(input()), "approved");
  for (const bad of [
    { app: { id: 1 } },
    { head_sha: other },
    { status: "queued" },
    { details_url: "https://example.org" },
  ])
    assert.notEqual(
      evidence({ ...input(), checks: [{ ...approval, ...bad }, task] }),
      "approved",
    );
  for (const bad of [
    { actor: { ...actor, id: 2 } },
    { triggering_actor: human.user },
    { head_branch: "fork" },
    { path: "agent-repair.yml" },
    { display_title: "Review #28 [aaa]" },
    { display_title: "Respond to mention on #27 [ceb9a]" },
  ])
    assert.equal(
      evidence({ ...input(), run: () => ({ ...source, ...bad }) }),
      "unverified",
    );
});
test("human sign-off expires on push, dismissal, missing write access or self review", () => {
  const valid = (reviews, head = sha, id = actor.id, write = true) =>
    humanReviews(reviews, head, id, () => write).humanApproved;
  assert.ok(valid([human]));
  assert.ok(!valid([human], other));
  assert.ok(!valid([human], sha, 77));
  assert.ok(!valid([human], sha, actor.id, false));
  assert.ok(!valid([human, { ...human, state: "DISMISSED" }]));
});
test("outstanding requests and threads block approval, comments do not clear them", () => {
  const request = { ...human, state: "CHANGES_REQUESTED", commit_id: other };
  assert.ok(assessment(input()).reviewPassed);
  assert.ok(
    !assessment({ ...input(), threads: [{ isResolved: false }] }).reviewPassed,
  );
  assert.ok(
    !assessment({
      ...input(),
      reviews: [submitted, request, { ...human, state: "COMMENTED" }],
    }).reviewPassed,
  );
  assert.ok(
    assessment({ ...input(), reviews: [request, human, submitted] })
      .reviewPassed,
  );
  assert.ok(!assessment({ ...input(), reviews: [] }).reviewPassed);
});

const snapshot = {
  policy,
  sha,
  review: { failed: ["lint"], ai: "negative" },
  ledger: [],
  expected: sha,
  enabled: true,
};
test("stop, missing evidence, stale input, pending and duplicate", () => {
  for (const [patch, reason] of [
    [{ enabled: false }, "stopped"],
    [{ expected: other }, "stale"],
    [{ policy: { ...policy, paused: true } }, "stopped"],
    [{ policy: { ...policy, needsHuman: true } }, "stopped"],
    [{ policy: { ...policy, sensitivePaths: ["AGENTS.md"] } }, "human"],
    [{ review: { requested: true } }, "human"],
    [{ review: { failed: [], ai: "missing" } }, "waiting"],
    [{ review: { failed: null, ai: "negative" } }, "waiting"],
    [{ ledger: [{ sha }] }, "duplicate"],
    [{ ledger: [{ sha, pending: true }] }, "busy"],
    [{ ledger: [{ sha: other }, { sha: other }] }, "escalate"],
    [
      {
        ledger: [{ sha: other }, { sha: other }],
        review: { ai: "approved", failed: [] },
      },
      "no-fix",
    ],
    [{ review: { ai: "approved", failed: ["test"] } }, "reserve"],
    [{ review: { ai: "negative", failed: [] } }, "reserve"],
  ])
    assert.equal(decide({ ...snapshot, ...patch }), reason);
});
test("two signals, imported manual #27, single reservation before launch, then escalation", () => {
  const data = input();
  data.checks = data.checks.map((c) =>
    ["megalinter", "pullfrog-approval"].includes(c.name)
      ? { ...c, conclusion: "failure" }
      : c,
  );
  const review = assessment(data);
  assert.deepEqual(review.failed, ["megalinter"]);
  assert.equal(review.ai, "negative");
  const ledger = manual(repo, 27);
  assert.equal(ledger[0].manual, true);
  assert.equal(manual(repo, 28).length, 0);
  const writes = [];
  const api = {
    snapshot: () => ({ policy, sha, review, ledger }),
    consume: (entry) => {
      entry.consumed = true;
    },
    claim: (number, slot, head, runId, issue) => {
      writes.push(slot);
      ledger.push({ number, slot, issue, sha: head, runId, pending: true });
    },
    escalate: () => writes.push("needs-human"),
  };
  const act = (mode, runId = 42) =>
    control(api, 27, {
      mode,
      runId,
      issue: 26,
      enabled: true,
      expected: sha,
      slot: 2,
    }).decision;
  assert.equal(act("preview"), "reserve");
  assert.deepEqual(writes, []);
  assert.throws(() => act("launch"), /not-owner/);
  assert.equal(act("reserve"), "reserved");
  assert.equal(act("reserve"), "busy");
  assert.throws(() => act("launch", 43), /not-owner/);
  assert.equal(act("launch"), "launch");
  ledger[1].pending = false;
  assert.equal(act("reserve"), "escalate");
  assert.deepEqual(writes, [2, "needs-human"]);
});
test("concurrent writers with identical snapshots compete for the same immutable ref", async () => {
  const refs = new Set();
  const api = {
    post: (path, body) => {
      if (path === "git/tags") return { sha: body.message };
      assert.equal(path, "git/refs");
      if (refs.has(body.ref)) throw Error("422");
      refs.add(body.ref);
      return { ref: body.ref, object: { sha: body.sha } };
    },
  };
  const results = await Promise.allSettled(
    [1, 2].map(async (id) => claim(api, 9, 1, sha, id, 26)),
  );
  assert.deepEqual(
    results.map((r) => r.status),
    ["fulfilled", "rejected"],
  );
  assert.deepEqual([...refs], ["refs/tags/agent-repair/9/1"]);
});
test("active Pullfrog run blocks a second worker even with a CI failure", () => {
  const data = input();
  data.checks.push({ ...approval, name: "pullfrog", status: "in_progress" });
  const review = assessment(data);
  assert.equal(review.reviewPassed, false);
  assert.equal(
    decide({ ...snapshot, review: { ...review, failed: ["test"] } }),
    "busy",
  );
});

function memoryGit() {
  const refs = new Map(),
    tags = new Map();
  return {
    refs,
    tags,
    get(path) {
      if (path.startsWith("git/matching-refs/"))
        return [...refs.values()].filter((r) =>
          r.ref.startsWith(path.replace("git/matching-refs/", "refs/")),
        );
      if (path.startsWith("git/tags/")) return tags.get(path.slice(9));
      assert.equal(path, "actions/runs/77");
      return {
        id: 77,
        run_attempt: 1,
        path: ".github/workflows/agent-repair.yml",
        head_branch: "main",
        status: "in_progress",
      };
    },
    post(path, body) {
      if (path === "git/tags") {
        tags.set(other, {
          ...body,
          object: { type: "commit", sha: body.object },
        });
        return { sha: other };
      }
      assert.equal(path, "git/refs");
      if (refs.has(body.ref)) throw Error("422");
      const result = { ref: body.ref, object: { sha: body.sha, type: "tag" } };
      refs.set(body.ref, result);
      return result;
    },
  };
}
const request = {
  enabled: true,
  mode: "launch",
  expected: sha,
  issue: 26,
  runId: 77,
  slot: 1,
};
test("persisted binding, issue substitution and replay after a failed agent start", () => {
  const git = memoryGit();
  const api = {
    snapshot: () => ({ ...snapshot, ledger: readLedger(git, repo, 31) }),
    claim: (...args) => claim(git, ...args),
    consume: (entry) => consume(git, entry),
  };
  const act = (patch = {}, n = 31) => control(api, n, { ...request, ...patch });
  assert.throws(() => act({ mode: "reserve", issue: 99 }), /issue-changed/);
  assert.equal(act({ mode: "reserve" }).decision, "reserved");
  const saved = JSON.parse(git.tags.get(other).message);
  assert.deepEqual(saved, { number: 31, issue: 26, slot: 1, sha, runId: 77 });
  assert.throws(() => act({}, 32), /not-owner/);
  for (const patch of [{ expected: other }, { slot: 2 }, { runId: 78 }])
    assert.throws(() => act(patch), /not-owner/);
  const swapped = {
    ...api,
    snapshot: () => ({
      ...api.snapshot(),
      policy: { ...policy, issue: { number: 88, labels: [] } },
    }),
  };
  assert.throws(() => control(swapped, 31, request), /issue-changed/);
  assert.throws(
    () => control(swapped, 31, { ...request, issue: 88 }),
    /not-owner/,
  );
  assert.throws(() => act({ mode: "verify" }), /invalid-consumption/);
  assert.equal(git.refs.size, 1);
  assert.equal(act().decision, "launch");
  assert.equal(act({ mode: "verify" }).decision, "verified");
  assert.throws(() => act(), /invalid-consumption/);
  assert.equal(git.refs.size, 2);
  git.refs.get("refs/tags/agent-repair/used/31/1").object.sha = sha;
  assert.throws(() => act({ mode: "verify" }), /foreign-receipt/);
});

// Both workers have the same stale snapshot. Model create-only Git refs
// with compareExchange so only one request can return a launch target.
test("parallel consumption publishes exactly one target", async () => {
  const state = new SharedArrayBuffer(8);
  const entry = {
    number: 31,
    slot: 1,
    issue: 26,
    runId: 77,
    sha,
    pending: true,
    tagSha: other,
  };
  const source = `
 import {parentPort,workerData} from "node:worker_threads";
 import {control} from "${new URL("./repair.mjs", import.meta.url)}";
 import {consume} from "${new URL("./repair-api.mjs", import.meta.url)}";
 const {state,snapshot,request}=workerData;
 const flags=new Int32Array(state);
 const git={post(path,body){
  if(path!=="git/refs"||body.ref!=="refs/tags/agent-repair/used/31/1")throw Error("wrong-ref");
  Atomics.add(flags,0,1);
  Atomics.notify(flags,0);
  if(Atomics.wait(flags,0,1,5000)==="timed-out")throw Error("worker-timeout");
  if(Atomics.compareExchange(flags,1,0,1)!==0)throw Error("422");
  return {ref:body.ref,object:{sha:body.sha}};
 }};
 try{
 parentPort.postMessage(control({snapshot:()=>snapshot,consume:e=>consume(git,e)},31,request).decision);
 }catch(error){parentPort.postMessage(error.message)}
 `;
  const start = () =>
    new Promise((resolve, reject) => {
      const worker = new Worker(
        new URL("data:text/javascript," + encodeURIComponent(source)),
        {
          workerData: {
            state,
            request,
            snapshot: { ...snapshot, ledger: [entry] },
          },
        },
      );
      worker.once("error", reject);
      worker.once("message", resolve);
    });
  assert.deepEqual((await Promise.all([start(), start()])).sort(), [
    "422",
    "launch",
  ]);
});

function manualReview() {
  const data = input();
  data.run = (check) =>
    check.name === "pullfrog-approval"
      ? { ...source, display_title: "Respond to mention on #27 [62f0d]" }
      : input().run(check);
  data.checks[0] = { ...approval, conclusion: "failure" };
  return data;
}

test("manual P1 is actionable only for repair, never for approval", () => {
  const data = manualReview();
  data.policy = { ...policy, requiresHuman: false };
  const review = assessment(data);
  assert.equal(review.ai, "negative");
  assert.equal(review.reviewPassed, false);
  assert.equal(decide({ ...snapshot, review }), "reserve");
  assert.equal(
    decide({ ...snapshot, review, ledger: [{ sha: other }, { sha: other }] }),
    "escalate",
  );
  data.checks[0] = approval;
  assert.equal(assessment(data).ai, "unverified");
  assert.equal(assessment(data).reviewPassed, false);
});

test("manual negative and failed CI produce a single preview target without writing", () => {
  const data = manualReview();
  data.checks.find((c) => c.name === "test").conclusion = "failure";
  data.threads = [{ isResolved: false }];
  const review = assessment(data);
  assert.deepEqual(review.failed, ["test"]);
  const api = { snapshot: () => ({ ...snapshot, review }) };
  const result = control(api, 27, { mode: "preview", enabled: true });
  assert.equal(result.decision, "reserve");
  assert.equal(result.attempts, 0);
  assert.equal(result.review.reviewPassed, false);
});

test("reject mixed runs including a later repair on the same SHA, wrong App, suite or PR", () => {
  for (const patch of [
    { details_url: task.details_url + "4" },
    { app: { id: 1 } },
    { head_sha: other },
    { check_suite: { id: 555 } },
    { pull_requests: [{ number: 99, head: { sha } }] },
    { status: "in_progress" },
    { completed_at: "2026-12-26T15:26:57Z" },
    { completed_at: "2026-12-26T15:28:45Z" },
    { conclusion: "failure" },
  ]) {
    const data = manualReview();
    data.checks[1] = { ...task, id: 1001, ...patch };
    assert.equal(evidence(data), "unverified");
  }
  const data = input();
  data.checks.push({ ...task, id: 997, details_url: task.details_url + "4" });
  assert.equal(evidence(data), "unverified");
});
test("reject absent, ambiguous, stale or unrelated GitHub Reviews", () => {
  for (const reviews of [
    [],
    [submitted, submitted],
    ...[
      { commit_id: other },
      { user: { ...actor, id: 42 } },
      { user: human.user },
      { state: "DISMISSED" },
      { pull_request_url: submitted.pull_request_url + "1" },
      { submitted_at: "2026-12-26T15:26:57Z" },
      { submitted_at: "2026-12-26T15:29:00Z" },
      { submitted_at: null },
    ].map((change) => [{ ...submitted, ...change }]),
  ]) {
    assert.equal(evidence({ ...manualReview(), reviews }), "unverified");
  }
});
test("reject self-review, a commit created during the run, or a foreign workflow", () => {
  const data = input();
  for (const patch of [
    { workflow_id: 1 },
    { repository: { full_name: "other/project" } },
    { run_attempt: 2 },
    { display_title: "Respond to mention on #30 [ab1]" },
  ]) {
    assert.equal(
      evidence({ ...data, run: () => ({ ...source, ...patch }) }),
      "unverified",
    );
  }
  assert.equal(
    evidence({
      ...data,
      suite: () => ({ ...data.suite(), created_at: submitted.submitted_at }),
    }),
    "unverified",
  );
  assert.equal(
    evidence({ ...data, ledger: [{ runId: source.id }] }),
    "unverified",
  );
  assert.equal(
    evidence({
      ...data,
      run: () => ({ ...source, display_title: "Review #27 [123ab]" }),
    }),
    "approved",
  );
});
