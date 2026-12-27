import { requireData } from "./github.mjs";
import { decide } from "./repair.mjs";
import { bot } from "./review.mjs";
import { IneligiblePr } from "./validate-pr.mjs";

export function decision(snapshot, expected) {
  const { policy, review } = snapshot;
  if (policy.status !== "validated" || policy.paused) return "blocked";
  if (policy.requiresHuman || !policy.autoMergeEligible) return "manual";
  const repair = decide({ ...snapshot, expected, enabled: true });
  if (repair !== "no-fix") return repair;
  return review.reviewPassed ? "automatic" : "review";
}

function assess(api, pr) {
  if (pr.user.type === "User") return { result: "human-pr" };
  if (!bot(pr.user) || pr.draft) return { result: "blocked" };
  const snapshot = api.snapshot(pr.number);
  const { issue, type, size } = snapshot.policy;
  return {
    result: decision(snapshot, pr.head.sha),
    issue: issue.number,
    type,
    size,
  };
}

export function inspect(api, { number }) {
  const pulls = api.pulls();
  const candidates = [];
  for (const pr of pulls) {
    if (number && pr.number !== number) continue;
    const sha = pr.head.sha;
    requireData(/^[a-f0-9]{40}$/.test(sha), "invalid-sha");
    let row;
    try {
      row = assess(api, pr);
    } catch (error) {
      if (
        !(error instanceof IneligiblePr) &&
        error.message !== "stale-or-unprotected-main"
      )
        throw error;
      row = { result: error.message };
    }
    console.log("merge", pr.number, sha, row.result);
    if (row.result === "automatic")
      candidates.push({ number: pr.number, sha, ...row });
  }
  return candidates;
}

export async function mergeOne(api, target, submit) {
  const pulls = api.pulls();
  const pr = pulls.find((p) => p.number === target.number);
  requireData(pr && pr.head.sha === target.sha && bot(pr.user), "stale-target");
  const fresh = assess(api, pr);
  requireData(
    fresh.result === "automatic" &&
      fresh.issue === target.issue &&
      fresh.type === target.type &&
      fresh.size === target.size,
    "changed-eligibility",
  );
  return submit(pr.number, target.sha);
}
