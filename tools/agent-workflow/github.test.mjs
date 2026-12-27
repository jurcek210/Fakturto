import { previewTargets, processBatch } from "./repair.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { github } from "./github.mjs";
import { validatePr } from "./validate-pr.mjs";

const repo = "jurcek210/Fakturto";
const repository = { nameWithOwner: repo };
const page = (nodes, totalCount = nodes.length, endCursor = null) => ({
  nodes,
  totalCount,
  pageInfo: { hasNextPage: endCursor !== null, endCursor },
});
function fixture() {
  const pr = {
    number: 42,
    state: "OPEN",
    isDraft: false,
    baseRefName: "main",
    baseRefOid: "b".repeat(40),
    headRefOid: "a".repeat(40),
    changedFiles: 1,
    headRepository: repository,
    author: { login: "pullfrog", databaseId: 226033991, __typename: "Bot" },
  };
  const issue = { number: 11, state: "OPEN", issueType: { name: "Bug" } };
  const pages = {
    issueTypes: page([{ name: "Bug", isEnabled: true }]),
    closingIssuesReferences: page([{ number: 11, repository }]),
    closedByPullRequestsReferences: page([
      { number: 42, state: "OPEN", repository },
    ]),
    issueLabels: page([{ name: "size:small" }]),
    prLabels: page([]),
  };
  const api = {
    query(query, { number, cursor }) {
      const field =
        Object.keys(pages).find((key) => query.includes(key + "(")) ??
        (query.includes("labels(")
          ? number === 11
            ? "issueLabels"
            : "prLabels"
          : null);
      const value = field
        ? {
            [field.endsWith("Labels") ? "labels" : field]:
              pages[field + (cursor ?? "")],
          }
        : number === 11
          ? issue
          : pr;
      const content =
        number === undefined
          ? value
          : { [number === 11 ? "issue" : "pullRequest"]: value };
      return structuredClone({
        data: {
          repository: {
            ...repository,
            owner: { __typename: "User" },
            ...content,
          },
        },
      });
    },
    files: () => [{ filename: "frontend/src/index.css", status: "modified" }],
  };
  return {
    pr,
    issue,
    pages,
    api,
    run: (expectAgent = false) => validatePr(repo, 42, { api, expectAgent }),
  };
}

test("single open Pullfrog PR with linked Bug", () => {
  const r = fixture().run();
  assert.equal(r.issue.number, 11);
  assert.equal(r.kind, "pullfrog");
  assert.equal(r.status, "validated");
  assert.equal(r.autoMergeEligible, true);
});
for (const [name, change, message] of [
  [
    "missing link",
    (f) => (f.pages.closingIssuesReferences = page([])),
    /expected-one/,
  ],
  [
    "multiple links",
    (f) =>
      (f.pages.closingIssuesReferences = page([
        { number: 11, repository },
        { number: 12, repository },
      ])),
    /expected-one/,
  ],
  [
    "foreign issue",
    (f) =>
      (f.pages.closingIssuesReferences.nodes[0].repository = {
        nameWithOwner: "other/project",
      }),
    /foreign-issue/,
  ],
  ["wrong base", (f) => (f.pr.baseRefName = "dev"), /wrong-base/],
  ["closed issue", (f) => (f.issue.state = "CLOSED"), /issue-not-open/],
  ["closed PR", (f) => (f.pr.state = "CLOSED"), /not-open/],
  ["missing SHA", (f) => delete f.pr.headRefOid, /invalid-sha/],
  ["wrong author ID", (f) => (f.pr.author.databaseId = 1), /identity-mismatch/],
  ["invalid size", (f) => (f.pages.issueLabels = page([])), /invalid-size/],
  [
    "missing type field",
    (f) => delete f.issue.issueType,
    /missing-or-disabled/,
  ],
  [
    "truncated page",
    (f) => (f.pages.issueLabels.totalCount = 2),
    /incomplete-page/,
  ],
  ["empty file response", (f) => (f.api.files = () => []), /incomplete-files/],
  [
    "incomplete rename",
    (f) => (f.api.files = () => [{ filename: "README.md", status: "renamed" }]),
    /invalid-path/,
  ],
  [
    "stale SHA",
    (f) => {
      const files = f.api.files;
      f.api.files = () => {
        f.pr.headRefOid = "c".repeat(40);
        return files();
      };
    },
    /pr-changed/,
  ],
]) {
  test(name, () => {
    const f = fixture();
    change(f);
    assert.throws(() => f.run(), message);
  });
}

test("duplicate implementation on second page", () => {
  const f = fixture();
  f.pages.closedByPullRequestsReferences = page(
    [{ number: 42, state: "OPEN", repository }],
    2,
    "next",
  );
  f.pages.closedByPullRequestsReferencesnext = page(
    [{ number: 43, state: "OPEN", repository }],
    2,
  );
  assert.throws(() => f.run(), /duplicate-or-inconsistent/);
});
test("human pull request is outside the process unless explicitly expected", () => {
  const f = fixture();
  f.pr.author = { login: "developer", databaseId: 98, __typename: "User" };
  f.pages.closingIssuesReferences = page([]);
  assert.equal(f.run().status, "not-applicable");
  assert.equal(f.run(true).status, "blocked");
  f.pr.author.__typename = "Bot";
  assert.equal(f.run().status, "blocked");
});
test("fallback requires confirmed unavailability, not an unassigned type", () => {
  const f = fixture();
  f.issue.issueType = null;
  f.pages.issueLabels = page([{ name: "type:bug" }, { name: "size:small" }]);
  assert.throws(() => f.run(), /invalid-type/);
  f.pages.issueTypes = page([]);
  assert.equal(f.run().type, "bug");
  delete f.issue.issueType;
  assert.throws(() => f.run(), /missing-or-disabled/);
});
test("partial GraphQL data with errors is rejected", () => {
  const f = fixture(),
    query = f.api.query;
  f.api.query = (...args) => ({
    ...query(...args),
    errors: [{ message: "forbidden" }],
  });
  assert.throws(() => f.run(), /graphql-error/);
});
test("pause on second label page blocks automation", () => {
  const f = fixture();
  f.pages.prLabels = page([{ name: "documentation" }], 2, "next");
  f.pages.prLabelsnext = page([{ name: "agent:paused" }], 2);
  const result = f.run();
  assert.equal(result.status, "paused");
  assert.equal(result.autoMergeEligible, false);
});
test("repeated cursor is rejected", () => {
  const f = fixture();
  f.pages.issueLabels = f.pages.issueLabelsnext = page(
    [{ name: "size:small" }],
    3,
    "next",
  );
  assert.throws(() => f.run(), /invalid-cursor/);
});
test("all file pages including original path of last rename", () => {
  const f = fixture(),
    calls = [];
  f.pr.changedFiles = 101;
  f.api.files = (repository, number, index) => {
    calls.push([repository, number, index]);
    if (index === 1)
      return Array.from({ length: 100 }, (_, i) => ({
        filename: "docs/" + i + ".md",
        status: "added",
      }));
    return [
      {
        filename: "docs/note.md",
        previous_filename: "backend/src/access.ts",
        status: "renamed",
      },
    ];
  };
  const result = f.run();
  assert.deepEqual(calls, [
    [repo, 42, 1],
    [repo, 42, 2],
  ]);
  assert.deepEqual(result.sensitivePaths, ["backend/src/access.ts"]);
  assert.equal(result.autoMergeEligible, false);
});
test("invalid inputs rejected before transport", () => {
  assert.throws(() => github(repo, {}).pull(-1), /invalid-number/);
  assert.throws(() => github(repo, {}).files(42, 3001), /invalid-file-count/);
});

const preview = { mode: "preview", enabled: true };
test("explicit dry-run for human PR #34 reports human-pr without repair targets", () => {
  const api = { pulls: () => [{ number: 34, user: { type: "User" } }] };
  const reports = [];
  const report = (row) => reports.push(row);
  const targets = previewTargets(api, "34", report);
  assert.deepEqual(processBatch(api, targets, preview, report), {
    next: [],
    signals: [],
  });
  assert.deepEqual(reports, [{ number: 34, decision: "human-pr" }]);
});

test("targeted preview propagates unexpected API failures", () => {
  const api = {
    pulls() {
      throw new Error("github-request-failed");
    },
  };
  assert.throws(() => previewTargets(api, "34", assert.fail), /github-request-failed/);
});

function batchClient(blocked) {
  return {
    snapshot(number) {
      const policy = number === 24 ? blocked.run() : fixture().run();
      return {
        policy,
        sha: policy.pr.headRefOid,
        review: { failed: ["lint"], ai: "approved" },
        ledger: [],
      };
    },
  };
}

test("unlinked PR #24 cannot enter the repair batch or hide the next valid PR", () => {
  const blocked = fixture();
  blocked.pages.closingIssuesReferences = page([]);
  const api = batchClient(blocked);
  const reports = [];
  const result = processBatch(
    api,
    [{ number: 24 }, { number: 42 }],
    preview,
    (r) => reports.push(r),
  );
  assert.deepEqual(reports[0], {
    number: 24,
    decision: "blocked",
    reason: "expected-one-issue",
  });
  assert.equal(reports[1].decision, "reserve");
  assert.deepEqual(
    result.next.map((t) => t.number),
    [42],
  );
  assert.deepEqual(result.signals, []);
});

test("ineligible PRs produce neither dispatch signals nor targets at any stage", () => {
  for (const change of [
    (f) => {
      f.pages.closingIssuesReferences = page([]);
    },
    (f) => {
      f.issue.state = "CLOSED";
    },
    (f) => {
      f.pages.issueLabels = page([]);
    },
  ]) {
    const blocked = fixture();
    change(blocked);
    for (const mode of ["preview", "reserve", "launch", "verify"]) {
      const target = {
        number: 24,
        sha: blocked.pr.headRefOid,
        issue: 11,
        slot: 1,
      };
      const result = processBatch(
        batchClient(blocked),
        [target],
        { mode, enabled: true, runId: 123 },
        (r) => assert.equal(r.decision, "blocked"),
      );
      assert.deepEqual(result, { next: [], signals: [] });
    }
  }
});

test("API, identity, cross-repository and incomplete data errors abort the batch", () => {
  for (const change of [
    (f) => {
      f.pages.closingIssuesReferences = page([], 1);
    },
    (f) => {
      f.pr.author.databaseId = 1;
    },
    (f) => {
      f.pr.headRepository = { nameWithOwner: "other/project" };
    },
    (f) => {
      delete f.issue.state;
    },
    (f) => {
      f.api.query = () => ({ errors: [{}] });
    },
    (f) => {
      f.api.query = () => {
        throw new Error("expected-one-issue");
      };
    },
  ]) {
    const bad = fixture();
    change(bad);
    assert.throws(() =>
      processBatch(
        batchClient(bad),
        [{ number: 42 }, { number: 24 }],
        preview,
        () => {},
      ),
    );
  }
});

test("a disappearing link during revalidation remains fatal", () => {
  const changed = fixture();
  const files = changed.api.files;
  changed.api.files = () => {
    changed.pages.closingIssuesReferences = page([]);
    return files();
  };
  assert.throws(
    () =>
      processBatch(batchClient(changed), [{ number: 24 }], preview, () => {}),
    /expected-one-issue/,
  );
});
