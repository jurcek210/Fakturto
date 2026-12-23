import test from "node:test";
import assert from "node:assert/strict";
import { classifyIssue, evaluatePolicy } from "./policy.mjs";

const base = {
  ownerType: "User",
  issue: { type: { name: "Bug" }, labels: [{ name: "size:small" }] },
  prLabels: [],
  changedFiles: 1,
  files: [{ filename: "frontend/src/index.css", status: "modified" }],
};
const evaluate = (overrides) => evaluatePolicy({ ...base, ...overrides });
function rejected(overrides) {
  const result = evaluate(overrides);
  assert.equal(result.valid, false);
  assert.equal(result.requiresHuman, true);
  assert.equal(result.autoMergeEligible, false);
}

for (const [type, size, planning, eligible] of [
  ["Bug", "small", "limited-change", true],
  ["Task", "small", "limited-change", true],
  ["Bug", "large", "plan-and-verification", false],
  ["Task", "large", "plan-and-verification", false],
  ["Feature", "small", "spec-plan-tasks", false],
  ["Feature", "large", "spec-plan-tasks", false],
]) {
  test(type + " " + size, () => {
    const issue = { type: { name: type }, labels: ["size:" + size] };
    const result = evaluate({ issue });
    assert.equal(result.valid, true);
    assert.equal(result.planning, planning);
    assert.equal(result.size, size);
    assert.equal(result.type, type.toLowerCase());
    assert.equal(result.autoMergeEligible, eligible);
    assert.equal(result.requiresHuman, !eligible);
    const fallback = {
      type: null,
      labels: [...issue.labels, "type:" + type.toLowerCase()],
    };
    assert.deepEqual(
      evaluate({ issue: fallback, typesAvailable: false }),
      result,
    );
    rejected({ issue: fallback });
    rejected({ issue: fallback, typesAvailable: true });
    rejected({
      issue: fallback,
      typesAvailable: false,
      ownerType: "Organization",
    });
  });
}

test("missing, unknown or conflicting type", () => {
  for (const type of [undefined, null, {}, { name: "Other" }]) {
    rejected({ issue: { type, labels: ["size:small"] } });
  }
  for (const type of [undefined, { name: "Other" }, { name: "Bug" }]) {
    rejected({ issue: { type, labels: ["size:small", "type:task"] } });
  }
  rejected({
    issue: { type: null, labels: ["size:small", "type:bug", "type:task"] },
  });
  assert.equal(
    classifyIssue({ ...base.issue, labels: ["type:bug", "SIZE:SMALL"] }, "User")
      .type,
    "bug",
  );
});

test("exactly one valid size", () => {
  for (const labels of [
    [],
    ["size:medium"],
    ["size:small", "size:large"],
    ["size:small", "size:small"],
    ["size:small", "size:unknown"],
  ]) {
    rejected({ issue: { ...base.issue, labels } });
  }
});

for (const label of ["agent:paused", "needs-human", "sensitive"]) {
  test(label + " on issue or PR", () => {
    for (const result of [
      evaluate({ prLabels: [label] }),
      evaluate({
        issue: { ...base.issue, labels: ["size:small", { name: label }] },
      }),
    ]) {
      assert.equal(result.valid, true);
      assert.equal(result.autoMergeEligible, false);
      assert.equal(result.paused, label === "agent:paused");
      assert.equal(result.requiresHuman, label !== "agent:paused");
    }
  });
}

for (const filename of [
  "backend/src/invoiceStatus.ts",
  "backend/src/invoiceArchiveCsv.ts",
]) {
  test("invoice security requires approval: " + filename, () => {
    for (const change of [
      { filename, status: "modified" },
      { filename, status: "removed" },
      {
        filename: "docs/note.md",
        status: "renamed",
        previous_filename: filename,
      },
    ]) {
      const result = evaluate({ files: [change] });
      assert.equal(result.valid, true);
      assert.deepEqual(result.sensitivePaths, [filename]);
      assert.equal(result.requiresHuman, true);
      assert.equal(result.autoMergeEligible, false);
    }
  });
}

test("small bug with a sensitive deletion or modification", () => {
  for (const filename of [
    ".github/workflows/pullfrog.yml",
    "AGENTS.md",
    ".codex/config.toml",
    ".agents/skills/write-tests/SKILL.md",
    "tools/agent-workflow/policy.mjs",
    "backend/src/middleware/auth.ts",
    "backend/src/access.ts",
    "backend/src/routes/clients.ts",
    "frontend/src/components/RequireAuth.tsx",
    "backend/prisma/migrations/001/migration.sql",
    "backend/.env.local",
    "backend/Dockerfile",
    "frontend/vercel.json",
    "docker-compose.yml",
    "e2e/package-lock.json",
    "frontend/package.json",
  ]) {
    for (const status of ["removed", "modified"]) {
      const result = evaluate({ files: [{ filename, status }] });
      assert.deepEqual(result.sensitivePaths, [filename]);
      assert.equal(result.requiresHuman, true);
      assert.equal(result.autoMergeEligible, false);
    }
  }
});

test("rename checks both paths, including after an ordinary change", () => {
  const file = "backend/src/access.ts";
  for (const [filename, previous_filename] of [
    ["docs/file.md", file],
    [file, "docs/file.md"],
  ]) {
    const result = evaluate({
      changedFiles: 2,
      files: [
        ...base.files,
        { filename, previous_filename, status: "renamed" },
      ],
    });
    assert.deepEqual(result.sensitivePaths, [file]);
    assert.equal(result.autoMergeEligible, false);
  }
});

test("missing metadata or incomplete diff never grants eligibility", () => {
  assert.equal(evaluatePolicy().valid, false);
  rejected({ ownerType: undefined });
  rejected({ files: [{ ...base.files[0], filename: "file\nname" }] });
  for (const key of ["issue", "files", "changedFiles", "prLabels"])
    rejected({ [key]: undefined });
  rejected({ issue: { type: { name: "Bug" } } });
  rejected({ prLabels: [null] });
  rejected({ changedFiles: 2 });
  rejected({ changedFiles: 0, files: [] });
  rejected({ changedFiles: 2, files: [...base.files, ...base.files] });
  for (const change of [
    { status: "renamed" },
    { status: "unknown" },
    { filename: undefined },
    { filename: "../file" },
    { filename: "/absolute" },
    { filename: "a\\b" },
  ]) {
    rejected({ files: [{ ...base.files[0], ...change }] });
  }
});
