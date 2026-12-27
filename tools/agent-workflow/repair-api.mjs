import { gh, requireData } from "./github.mjs";
import { validatePr } from "./validate-pr.mjs";
import { assessment, bot } from "./review.mjs";
import { manual } from "./repair.mjs";

function threads(repo, number) {
  const [owner, name] = repo.split("/");
  const query = `query($owner:String!,$name:String!,$number:Int!){
 repository(owner:$owner,name:$name){pullRequest(number:$number){
 reviewThreads(first:100){totalCount nodes{isResolved}}}}}`;
  const response = gh(
    ["graphql", "--input", "-"],
    JSON.stringify({ query, variables: { owner, name, number } }),
  );
  const rows = response.data?.repository?.pullRequest?.reviewThreads;
  requireData(
    !response.errors &&
      rows?.nodes?.length === rows?.totalCount &&
      rows.nodes.every((t) => typeof t.isResolved === "boolean"),
    "incomplete-threads",
  );
  return rows.nodes;
}

function decodeReservation(data, tag, number, slot) {
  const record = JSON.parse(data.message);
  requireData(
    data.tag === tag &&
      data.object.type === "commit" &&
      record.number === number &&
      record.slot === slot &&
      record.sha === data.object.sha &&
      /^[a-f0-9]{40}$/.test(record.sha) &&
      [record.issue, record.runId].every(
        (value) => Number.isSafeInteger(value) && value > 0,
      ),
    "invalid-tag",
  );
  return {
    number,
    slot,
    issue: record.issue,
    sha: record.sha,
    runId: record.runId,
  };
}

export function readLedger(api, repo, n) {
  const entries = manual(repo, n);
  const prefix = "tags/agent-repair/" + n + "/";
  const refs = api.get("git/matching-refs/" + prefix);
  requireData(
    Array.isArray(refs) && refs.length + entries.length <= 2,
    "bad-ledger",
  );
  for (const ref of refs) {
    const tag = prefix.slice(5) + (entries.length + 1);
    requireData(
      ref.ref === "refs/tags/" + tag && ref.object.type === "tag",
      "invalid-slot",
    );
    requireData(/^[a-f0-9]{40}$/.test(ref.object.sha), "bad-tag-sha");
    const data = api.get("git/tags/" + ref.object.sha);
    const record = decodeReservation(data, tag, n, entries.length + 1);
    const runId = record.runId;
    const run = api.get("actions/runs/" + runId);
    requireData(
      run.id === runId &&
        run.path === ".github/workflows/agent-repair.yml" &&
        run.head_branch === "main",
      "invalid-run",
    );
    entries.push({
      ...record,
      tagSha: ref.object.sha,
      pending: run.run_attempt === 1 && run.status === "in_progress",
    });
  }
  verifyReceipts(api, n, entries);
  return entries;
}

function verifyReceipts(api, n, entries) {
  const used = api.get("git/matching-refs/tags/agent-repair/used/" + n + "/");
  requireData(Array.isArray(used), "invalid-receipts");
  for (const receipt of used) {
    const reservation = entries.find(
      (entry) => entry.slot && receipt.ref === usedRef(entry),
    );
    requireData(
      reservation &&
        receipt.object.type === "tag" &&
        receipt.object.sha === reservation.tagSha,
      "foreign-receipt",
    );
    reservation.consumed = true;
  }
}

function usedRef({ number, slot }) {
  return "refs/tags/agent-repair/used/" + number + "/" + slot;
}

// Only the winner of this create-only request can publish a dispatch target.
export function consume(api, entry) {
  const ref = usedRef(entry);
  const created = api.post("git/refs", { ref, sha: entry.tagSha });
  requireData(
    created.ref === ref && created.object.sha === entry.tagSha,
    "consume-failed",
  );
}

export function claim(api, n, slot, sha, runId, issue) {
  const tag = "agent-repair/" + n + "/" + slot;
  const object = api.post("git/tags", {
    tag,
    message: JSON.stringify({ number: n, slot, sha, runId, issue }),
    object: sha,
    type: "commit",
  });
  const ref = "refs/tags/" + tag;
  // Creation only. A 409/422 is fatal, never retry with the next number.
  const created = api.post("git/refs", { ref, sha: object.sha });
  requireData(
    created.ref === ref && created.object.sha === object.sha,
    "claim-failed",
  );
}

function readChecks(api, sha) {
  const batches = api.pages("commits/" + sha + "/check-runs?filter=all");
  const checks = batches.flatMap((b) => b.check_runs);
  requireData(
    batches.every((b) => b.total_count === checks.length),
    "incomplete-checks",
  );
  return checks;
}

function runReader(api, repo) {
  const runs = new Map();
  return (check) => {
    const prefix = "https://github.com/" + repo + "/actions/runs/";
    requireData(check.details_url.startsWith(prefix), "foreign-run");
    const id = check.details_url.slice(prefix.length).split("/")[0];
    requireData(/^[1-9]\d*$/.test(id), "bad-run");
    if (!runs.has(id)) runs.set(id, api.get("actions/runs/" + id));
    return runs.get(id);
  };
}

export function publishReview(
  root,
  sha,
  state,
  description,
  { REVIEW_TOKEN, REVIEW_APP },
  request = gh,
) {
  requireData(REVIEW_TOKEN && REVIEW_APP, "missing-review-issuer");
  const context = "agent-review";
  const previous = request(
    [root + "commits/" + sha + "/statuses?per_page=100"],
    undefined,
    REVIEW_TOKEN,
  ).find((s) => s.context === context);
  const issuer = REVIEW_APP + "[bot]";
  if (
    previous?.creator?.login === issuer &&
    previous.state === state &&
    previous.description === description
  )
    return;
  const posted = request(
    [root + "statuses/" + sha, "--method", "POST", "--input", "-"],
    JSON.stringify({ context, state, description }),
    REVIEW_TOKEN,
  );
  requireData(posted.creator?.login === issuer, "unexpected-review-issuer");
}

export function client(repo, trustedSha) {
  requireData(/^[\w.-]+\/[\w.-]+$/.test(repo), "bad-repo");
  const root = "repos/" + repo + "/";
  const api = {
    get: (path) => gh([root + path]),
    post: (path, body) =>
      gh(
        [root + path, "--method", "POST", "--input", "-"],
        JSON.stringify(body),
      ),
    pages: (path) =>
      gh([
        "--paginate",
        "--slurp",
        root + path + (path.includes("?") ? "&" : "?") + "per_page=100",
      ]),
  };
  function snapshot(number) {
    const pr = api.get("pulls/" + number);
    const sha = pr.head.sha;
    requireData(
      bot(pr.user) && /^pullfrog\/[a-zA-Z0-9._/-]+$/.test(pr.head.ref),
      "wrong-frog-branch",
    );
    const ledger = readLedger(api, repo, number);
    const input = {
      repo,
      number,
      sha,
      ledger,
      suite: (id) => api.get("check-suites/" + id),
      checks: readChecks(api, sha),
      run: runReader(api, repo),
      reviews: api.pages("pulls/" + number + "/reviews").flat(),
      threads: threads(repo, number),
      canWrite: (login) =>
        ["admin", "write", "maintain"].includes(
          api.get("collaborators/" + encodeURIComponent(login) + "/permission")
            .permission,
        ),
    };
    const policy = validatePr(repo, number, { expectAgent: true });
    const review = assessment({ ...input, policy });
    const current = api.get("pulls/" + number);
    if (trustedSha) {
      const base = api.get("branches/main");
      requireData(
        base.protected === true &&
          base.commit.sha === trustedSha &&
          current.base.sha === trustedSha,
        "stale-or-unprotected-main",
      );
    }
    requireData(
      current.head.sha === sha &&
        current.head.ref === pr.head.ref &&
        policy.pr.headRefOid === sha,
      "changed-head",
    );
    return { policy, sha, ledger, review };
  }
  return {
    snapshot,
    pulls: () => api.pages("pulls?state=open&base=main").flat(),
    status(sha, state, description) {
      publishReview(root, sha, state, description, process.env);
    },
    open: () =>
      api
        .pages("pulls?state=open&base=main")
        .flat()
        .filter((p) => bot(p.user) && !p.draft)
        .map((p) => p.number),
    consume: (entry) => consume(api, entry),
    claim: (...args) => claim(api, ...args),
    escalate: (n) =>
      api.post("issues/" + n + "/labels", { labels: ["needs-human"] }),
  };
}
