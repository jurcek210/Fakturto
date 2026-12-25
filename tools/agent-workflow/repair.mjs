import { requireData } from "./github.mjs";

// A result SHA, not an automatic reservation or a trigger.
export function manual(repo, number) {
  return repo.toLowerCase() === "jurcek210/fakturto" && number === 27
    ? [{ manual: true, result: "fc2d6cc321a274adedc1190b4e5de168897de8c0" }]
    : [];
}

function restricted(policy, review) {
  return (
    review.requested ||
    policy.sensitivePaths.length > 0 ||
    policy.prLabels.includes("sensitive") ||
    policy.issue.labels.includes("sensitive")
  );
}

export function decide({ policy, sha, review, ledger, enabled, expected }) {
  if (
    !enabled ||
    policy.status !== "validated" ||
    policy.needsHuman ||
    policy.paused
  )
    return "stopped";
  if (expected !== sha || policy.pr.headRefOid !== sha) return "stale";
  return outcome(policy, review, ledger, sha);
}

function exhausted(ledger, sha, review) {
  return (
    ledger.length >= 2 &&
    (ledger.at(-1).sha === sha ||
      review.ai === "negative" ||
      review.failed?.length > 0)
  );
}

function outcome(policy, review, ledger, sha) {
  const previous = ledger.at(-1);
  if (previous?.pending || review.active) return "busy";
  if (exhausted(ledger, sha, review)) return "escalate";
  if (restricted(policy, review)) return "human";
  if (review.failed === null || !["approved", "negative"].includes(review.ai))
    return "waiting";
  if (review.ai === "approved" && !review.failed.length) return "no-fix";
  if (ledger.some((entry) => entry.sha === sha)) return "duplicate";
  return "reserve";
}

function verifyOwner(entry, request) {
  requireData(
    entry?.pending === true &&
      entry.number === request.number &&
      entry.issue === request.issue &&
      entry.sha === request.expected &&
      entry.runId === request.runId &&
      entry.slot === request.slot &&
      [1, 2].includes(entry.slot),
    "not-owner",
  );
  requireData(
    Boolean(entry.consumed) === (request.mode === "verify"),
    "invalid-consumption",
  );
}

function validateRequest(request, issue, ledger) {
  const { mode, runId, expected, slot } = request;
  requireData(
    ["reserve", "launch", "verify"].includes(mode) &&
      Number.isSafeInteger(runId) &&
      runId > 0 &&
      /^[0-9a-f]{40}$/.test(expected),
    "invalid-request",
  );
  requireData(
    Number.isSafeInteger(issue) && issue > 0 && issue === request.issue,
    "issue-changed",
  );
  if (mode !== "reserve") {
    requireData(slot === ledger.length, "not-owner");
    verifyOwner(ledger.at(-1), request);
  }
}

export function control(client, number, request) {
  const { mode, runId, enabled, expected } = request;
  const snapshot = client.snapshot(number);
  const { ledger, sha, review, policy } = snapshot;
  const issue = policy.issue.number;
  if (mode !== "preview")
    validateRequest({ ...request, number }, issue, ledger);
  const owned = mode === "launch" || mode === "verify";
  const history = owned ? ledger.slice(0, -1) : ledger;
  const decision = decide({
    ...snapshot,
    ledger: history,
    enabled,
    expected: expected ?? sha,
  });
  const result = {
    number,
    issue,
    sha,
    review,
    decision,
    attempts: ledger.length,
  };
  if (mode === "preview") return result;
  if (mode === "reserve" && decision === "escalate") client.escalate(number);
  if (decision !== "reserve") return result;
  const next = history.length + 1;
  requireData(next <= 2, "limit");
  if (mode === "reserve") client.claim(number, next, sha, runId, issue);
  if (mode === "launch") client.consume(ledger.at(-1));
  return {
    ...result,
    slot: next,
    decision: { reserve: "reserved", launch: "launch", verify: "verified" }[
      mode
    ],
  };
}
