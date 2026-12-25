import { requireData } from "./github.mjs";

export const bot = (user) =>
  user?.id === 226033991 &&
  user.login === "pullfrog[bot]" &&
  user.type === "Bot";

export function independent(run, number) {
  return (
    bot(run.actor) &&
    bot(run.triggering_actor) &&
    run.path === ".github/workflows/pullfrog.yml" &&
    run.event === "workflow_dispatch" &&
    run.head_branch === "main" &&
    run.conclusion === "success" &&
    new RegExp(
      "^Review(?: new commits on)? #" + number + " \\[[a-z0-9]+\\]$",
    ).test(run.display_title)
  );
}

function latest(checks, name, app, sha) {
  const rows = checks.filter(
    (c) => c.name === name && c.app?.id === app && c.head_sha === sha,
  );
  return rows.sort((a, b) => b.id - a.id)[0];
}

export function evidence({ repo, number, sha, checks, run }) {
  const check = latest(checks, "pullfrog-approval", 1768019, sha);
  if (!check || check.status !== "completed") return "missing";
  const source = run(check);
  if (
    check.details_url !==
      "https://github.com/" + repo + "/actions/runs/" + source.id ||
    !independent(source, number)
  )
    return "unverified";
  return (
    { failure: "negative", success: "approved" }[check.conclusion] ?? "unknown"
  );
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
  const task = latest(input.checks, "pullfrog", 1768019, input.sha);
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
