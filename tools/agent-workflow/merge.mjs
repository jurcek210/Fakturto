import { requireData } from "./github.mjs";
import { verifyPlanning } from "./planning.mjs";
import { bot } from "./review.mjs";
import { IneligiblePr } from "./validate-pr.mjs";

export function decision({ policy, sha, review, ledger }, expected) {
  if (sha !== expected || policy.pr.headRefOid !== expected) return "stale";
  if (policy.status !== "validated" || policy.paused) return "blocked";
  if (review.failed?.length !== 0 || ledger.some((r) => r.pending))
    return "ci-or-repair";
  if (review.ai !== "approved") return "review";
  if (policy.requiresHuman && !review.humanApproved) return "human-required";
  if (!review.reviewPassed) return "review";
  return policy.autoMergeEligible && !policy.requiresHuman
    ? "automatic"
    : "manual";
}

function assess(api, pr, pulls) {
  const sha = pr.head.sha;
  // Commit statuses are shared by all PRs on the same SHA.
  if (
    pulls.some(
      (p) =>
        p.number !== pr.number &&
        p.head.sha === sha &&
        (p.user.type !== "User" || pr.user.type !== "User"),
    )
  )
    return { result: "shared-head" };
  if (pr.user.type === "User") return { result: "human-pr" };
  if (!bot(pr.user) || pr.draft) return { result: "blocked" };
  const snapshot = api.snapshot(pr.number);
  const { issue, type, size } = snapshot.policy;
  const result = decision(snapshot, sha);
  // An issue-only edit can change the required plan without rerunning PR CI.
  if (result === "manual") {
    try {
      (api.verifyPlanning ?? verifyPlanning)(snapshot.policy);
    } catch {
      return { result: "planning-unverified" };
    }
  }
  return { result, issue: issue.number, type, size };
}

export function inspect(api, { number, publish }) {
  const pulls = api.pulls();
  const candidates = [];
  let failed = false;
  for (const pr of pulls) {
    if (number && pr.number !== number) continue;
    const sha = pr.head.sha;
    requireData(/^[a-f0-9]{40}$/.test(sha), "invalid-sha");
    let row;
    try {
      row = assess(api, pr, pulls);
    } catch (error) {
      const expected =
        error instanceof IneligiblePr ||
        error.message === "stale-or-unprotected-main";
      if (!expected) failed = true;
      row = { result: expected ? error.message : "verification-error" };
    }
    const ok = ["human-pr", "automatic", "manual"].includes(row.result);
    console.log("agent-review", pr.number, sha, row.result);
    if (publish) api.status(sha, ok ? "success" : "failure", row.result);
    if (row.result === "automatic")
      candidates.push({ number: pr.number, sha, ...row });
  }
  requireData(!failed, "review-verification-failed");
  return candidates;
}

export async function mergeOne(api, target, submit) {
  const pulls = api.pulls();
  const pr = pulls.find((p) => p.number === target.number);
  requireData(pr && pr.head.sha === target.sha && bot(pr.user), "stale-target");
  const fresh = assess(api, pr, pulls);
  requireData(
    fresh.result === "automatic" &&
      fresh.issue === target.issue &&
      fresh.type === target.type &&
      fresh.size === target.size,
    "changed-eligibility",
  );
  await submit(pr.number, target.sha);
}
