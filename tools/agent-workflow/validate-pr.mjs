import { isDeepStrictEqual } from "node:util";
import { pathToFileURL } from "node:url";
import { github, requireData } from "./github.mjs";
import { evaluatePolicy } from "./policy.mjs";

const botId = 226033991;

// Only confirmed policy decisions are local to a PR. API and integrity
// failures remain fatal, including changed data on the second read.
export class IneligiblePr extends Error {}

function eligible(ok, reason) {
  if (!ok) throw new IneligiblePr(reason);
}

function authorKind(author) {
  requireData(
    typeof author?.login === "string" &&
      author.login.trim() &&
      Number.isSafeInteger(author.databaseId) &&
      author.databaseId > 0,
    "invalid-author",
  );
  if (
    author.databaseId === botId ||
    author.login.toLowerCase() === "pullfrog"
  ) {
    requireData(
      author.databaseId === botId &&
        author.login === "pullfrog" &&
        author.__typename === "Bot",
      "identity-mismatch",
    );
    return "pullfrog";
  }
  requireData(["User", "Bot"].includes(author.__typename), "invalid-author");
  return author.__typename === "User" ? "human" : "other-bot";
}

function validateReferences(rows, repo, reason) {
  requireData(
    rows.every((row) => row.repository?.nameWithOwner === repo),
    reason,
  );
  const ids = rows.map((row) => row.number);
  requireData(
    ids.every((id) => Number.isSafeInteger(id) && id > 0) &&
      new Set(ids).size === ids.length,
    "invalid-references",
  );
}

function issueInput(client, repo, number, check = eligible) {
  const links = client.linked(number);
  validateReferences(links, repo, "foreign-issue");
  check(links.length === 1, "expected-one-issue");
  const link = links[0];
  const issue = client.issue(link.number);
  check(issue.state !== "CLOSED", "issue-not-open");
  requireData(issue.state === "OPEN", "invalid-issue-state");
  const active = client.active(issue.number);
  validateReferences(active, repo, "foreign-pr");
  requireData(
    active.every((pr) => pr.state === "OPEN") &&
      active.some((pr) => pr.number === number),
    "duplicate-or-inconsistent-pr",
  );
  check(active.length === 1, "duplicate-or-inconsistent-pr");
  const { nodes, ownerType } = client.types();
  requireData(
    nodes.every(
      (t) =>
        typeof t.name === "string" &&
        t.name.trim() &&
        typeof t.isEnabled === "boolean",
    ),
    "invalid-types",
  );
  const enabled = nodes.filter((t) => t.isEnabled).map((t) => t.name);
  requireData(
    issue.issueType === null || enabled.includes(issue.issueType?.name),
    "missing-or-disabled-type",
  );
  return {
    ownerType,
    typesAvailable: enabled.length > 0,
    issue: {
      number: issue.number,
      state: issue.state,
      type: issue.issueType,
      labels: client.labels("issue", issue.number),
    },
    prLabels: client.labels("pullRequest", number),
  };
}

export function validatePr(repo, number, { api, expectAgent = false } = {}) {
  const blocked = {
    status: "blocked",
    autoMergeEligible: false,
    requiresHuman: true,
  };
  const client = github(repo, api);
  const pr = client.pull(number);
  const kind = authorKind(pr.author);
  requireData(
    [pr.headRefOid, pr.baseRefOid].every(
      (sha) => typeof sha === "string" && /^[a-f0-9]{40}$/.test(sha),
    ),
    "invalid-sha",
  );
  requireData(
    typeof pr.baseRefName === "string" &&
      pr.baseRefName.length > 0 &&
      typeof pr.isDraft === "boolean",
    "invalid-pr",
  );
  const context = { kind, pr };
  if (kind !== "pullfrog") {
    if (expectAgent || kind === "other-bot")
      return { ...context, ...blocked, reason: "not-pullfrog" };
    return { ...context, status: "not-applicable", autoMergeEligible: false };
  }
  requireData(
    ["OPEN", "CLOSED", "MERGED"].includes(pr.state),
    "invalid-pr-state",
  );
  eligible(pr.state === "OPEN" && !pr.isDraft, "not-open-ready-pr");
  eligible(pr.baseRefName === "main", "wrong-base");
  requireData(pr.headRepository?.nameWithOwner === repo, "foreign-head");
  const input = issueInput(client, repo, number);
  const files = client.files(number, pr.changedFiles);
  const decision = evaluatePolicy({
    ...input,
    files,
    changedFiles: pr.changedFiles,
  });
  if (
    [
      "invalid-size",
      "invalid-type",
      "multiple-types",
      "conflicting-type",
    ].includes(decision.reason)
  )
    throw new IneligiblePr(decision.reason);
  requireData(decision.valid, decision.reason);
  requireData(isDeepStrictEqual(pr, client.pull(number)), "pr-changed");
  requireData(
    isDeepStrictEqual(input, issueInput(client, repo, number, requireData)),
    "issue-context-changed",
  );
  return {
    ...context,
    ...decision,
    issue: input.issue,
    prLabels: input.prLabels,
    status: decision.paused ? "paused" : "validated",
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const [repo, number, option] = process.argv.slice(2);
    requireData(
      process.argv.length === 4 ||
        (process.argv.length === 5 && option === "--expect-agent"),
      "invalid-arguments",
    );
    const result = validatePr(repo, Number(number), {
      expectAgent: option === "--expect-agent",
    });
    console.log(JSON.stringify(result, null, 2));
    if (!["validated", "not-applicable"].includes(result.status))
      process.exitCode = 1;
  } catch (error) {
    const reason = /^[a-z-]+$/.test(error.message)
      ? error.message
      : "validation-error";
    console.error(
      JSON.stringify({ status: "blocked", reason, autoMergeEligible: false }),
    );
    process.exitCode = 1;
  }
}
