import { requireData } from "./github.mjs";

export const bot = (user) =>
  user?.id === 226033991 &&
  user.login === "pullfrog[bot]" &&
  user.type === "Bot";

const appId = 1768019;

function trusted(run, { repo, ledger = [] }) {
  return (
    Number.isSafeInteger(run.id) &&
    run.id > 0 &&
    run.repository?.full_name === repo &&
    run.workflow_id === 462826624 &&
    run.run_attempt === 1 &&
    run.status === "completed" &&
    !ledger.some((entry) => entry.runId === run.id) &&
    validWorkflow(run)
  );
}

function validWorkflow(run) {
  return (
    bot(run.actor) &&
    bot(run.triggering_actor) &&
    run.path === ".github/workflows/pullfrog.yml" &&
    run.event === "workflow_dispatch" &&
    run.head_branch === "main" &&
    run.conclusion === "success"
  );
}

function latest(checks, name, app, sha) {
  const rows = checks.filter(
    (c) => c.name === name && c.app?.id === app && c.head_sha === sha,
  );
  return rows.sort((a, b) => b.id - a.id)[0];
}

function linked(check, { repo, number, sha }, source) {
  return (
    Number.isSafeInteger(check.id) &&
    check.id > 0 &&
    check.status === "completed" &&
    Date.parse(check.started_at) <= Date.parse(check.completed_at) &&
    Date.parse(check.completed_at) <= Date.parse(source.updated_at) &&
    check.details_url ===
      "https://github.com/" + repo + "/actions/runs/" + source.id &&
    check.pull_requests?.some(
      (pr) => pr.number === number && pr.head?.sha === sha,
    )
  );
}

function validSuite(input, task, approval) {
  const id = task.check_suite?.id;
  if (!Number.isSafeInteger(id) || id <= 0 || approval.check_suite?.id !== id)
    return false;
  const suite = input.suite(id);
  // GitHub, not the commit author, timestamps the suite for this head.
  return (
    suite.id === id &&
    suite.app?.id === appId &&
    suite.head_sha === input.sha &&
    Date.parse(suite.created_at) < Date.parse(task.started_at)
  );
}

function overlapping({ checks, sha }, task) {
  return checks.some(
    (c) =>
      c.name === "pullfrog" &&
      c.app?.id === appId &&
      c.head_sha === sha &&
      c.id !== task.id &&
      !(Date.parse(c.completed_at) < Date.parse(task.started_at)),
  );
}

function validReview({ reviews, repo, number, sha }, source, task, approval) {
  const start = Date.parse(source.run_started_at);
  const end = Date.parse(source.updated_at);
  const matches = reviews.filter(
    (r) =>
      bot(r.user) &&
      r.commit_id === sha &&
      Date.parse(r.submitted_at) >= start &&
      Date.parse(r.submitted_at) <= end,
  );
  if (matches.length !== 1) return false;
  const [r] = matches;
  const issued = Date.parse(r.submitted_at);
  return (
    Number.isSafeInteger(r.id) &&
    r.id > 0 &&
    r.pull_request_url ===
      "https://api.github.com/repos/" + repo + "/pulls/" + number &&
    ["COMMENTED", "APPROVED", "CHANGES_REQUESTED"].includes(r.state) &&
    !(r.state === "APPROVED" && approval.conclusion === "failure") &&
    !(r.state === "CHANGES_REQUESTED" && approval.conclusion === "success") &&
    Date.parse(task.started_at) <= issued &&
    issued <= Date.parse(task.completed_at) &&
    issued <= Date.parse(approval.completed_at)
  );
}

function verdict(source, number, conclusion) {
  const automatic = new RegExp(
    "^Review(?: new commits on)? #" + number + " \\[[a-z0-9]+\\]$",
  );
  const mention = new RegExp(
    "^Respond to mention on #" + number + " \\[[a-z0-9]+\\]$",
  );
  if (automatic.test(source.display_title)) {
    if (conclusion === "success") return "approved";
    if (conclusion === "failure") return "negative";
  }
  // A mention may supply a repair signal but never grant approval.
  if (mention.test(source.display_title) && conclusion === "failure")
    return "negative";
  return "unverified";
}

export function evidence(input) {
  const { checks, sha, number } = input;
  const approval = latest(checks, "pullfrog-approval", appId, sha);
  if (approval?.status !== "completed") return "missing";
  const task = latest(checks, "pullfrog", appId, sha);
  if (task?.conclusion !== "success" || task.id === approval.id)
    return "unverified";
  const source = input.run(approval);
  if (
    !trusted(source, input) ||
    !linked(task, input, source) ||
    !linked(approval, input, source) ||
    overlapping(input, task) ||
    !validSuite(input, task, approval) ||
    !validReview(input, source, task, approval)
  )
    return "unverified";
  return verdict(source, number, approval.conclusion);
}

export function humanReviews(reviews, sha, author, canWrite) {
  const last = new Map();
  for (const r of reviews) {
    requireData(
      r.user?.id &&
        [
          "COMMENTED",
          "PENDING",
          "APPROVED",
          "CHANGES_REQUESTED",
          "DISMISSED",
        ].includes(r.state),
      "bad-review",
    );
    if (["COMMENTED", "PENDING"].includes(r.state)) continue;
    last.set(r.user.id, r);
  }
  const rows = [...last.values()];
  return {
    requested: rows.some(
      (r) => r.state === "CHANGES_REQUESTED" && !bot(r.user),
    ),
    frogRequested: rows.some(
      (r) => r.state === "CHANGES_REQUESTED" && bot(r.user),
    ),
    humanApproved: rows.some(
      (r) =>
        r.user.type === "User" &&
        r.user.id !== author &&
        r.state === "APPROVED" &&
        r.commit_id === sha &&
        canWrite(r.user.login),
    ),
  };
}

const jobs = [
  "agent-policy-tests",
  "lint",
  "build",
  "test",
  "megalinter",
  "e2e",
  "agent-policy",
];
export function ciEvidence({ sha, checks, run, number }) {
  const failed = [];
  for (const name of jobs) {
    const check = latest(checks, name, 15368, sha);
    if (check?.status !== "completed") return null;
    const source = run(check);
    const workflow = name === "agent-policy" ? "agent-policy" : "ci-cd";
    if (
      source.path !== ".github/workflows/" + workflow + ".yml" ||
      source.event !== "pull_request" ||
      source.head_sha !== sha ||
      source.status !== "completed" ||
      !source.pull_requests.some(
        (p) => p.number === number && p.head.sha === sha,
      )
    )
      return null;
    if (check.conclusion === "failure" && name !== "agent-policy")
      failed.push(name);
    else if (check.conclusion !== "success") return null;
  }
  return failed;
}

export function assessment(input) {
  const { policy, threads } = input;
  const task = latest(input.checks, "pullfrog", appId, input.sha);
  const active = Boolean(task && task.status !== "completed");
  const ai = evidence(input);
  const human = humanReviews(
    input.reviews,
    input.sha,
    policy.pr.author.databaseId,
    input.canWrite,
  );
  const unresolved = threads.some((t) => !t.isResolved);
  const blocked = human.requested || human.frogRequested || unresolved;
  return {
    ai,
    active,
    ...human,
    unresolved,
    reviewPassed:
      !active &&
      ai === "approved" &&
      !blocked &&
      (!policy.requiresHuman || human.humanApproved),
    failed: ciEvidence(input),
  };
}
