import { execFileSync } from "node:child_process";
import { requireData } from "./github.mjs";

const planSections = ["Implementacija", "Strategija preverjanja"];

export function requirements({ planning, size, issue }, paths) {
  if (planning === "limited-change") return [];
  if (planning === "plan-and-verification") {
    return [[`docs/agent-plans/issue-${issue.number}.md`, planSections]];
  }
  requireData(planning === "spec-plan-tasks", "unknown-planning-mode");
  const folders = new Set(
    paths
      .map(
        (path) =>
          path.match(
            /^(docs\/specs\/\d{3,}-[a-z0-9-]+)\/(?:spec|plan|tasks)\.md$/,
          )?.[1],
      )
      .filter(Boolean),
  );
  requireData(folders.size === 1, "expected-one-feature-directory");
  const [folder] = folders;
  const large = size === "large";
  return [
    [
      folder + "/spec.md",
      ["Obseg", "Kriteriji sprejema", ...(large ? ["Robni primeri"] : [])],
    ],
    [
      folder + "/plan.md",
      [
        ...planSections,
        ...(large ? ["Arhitektura in ADR", "Odvisnosti", "Tveganja"] : []),
      ],
    ],
    [
      folder + "/tasks.md",
      ["Naloge", ...(large ? ["Integracijski preizkusi"] : [])],
    ],
  ];
}

function validateDocument(text, path, sections, number) {
  requireData(typeof text === "string", "missing-document " + path);
  const links = text.match(/^Issue:.*$/gm) ?? [];
  requireData(
    links.length === 1 && links[0].trim() === "Issue: #" + number,
    "wrong-issue " + path,
  );
  const parts = text.split(/^## /m).slice(1);
  for (const section of sections) {
    const part = parts.find((p) => p.split("\n")[0].trim() === section);
    const body = part?.split("\n").slice(1).join(" ").trim();
    requireData(
      body && /\p{L}/u.test(body) && !/^(?:todo|tbd|xxx)\b/i.test(body),
      "missing-section " + section + " " + path,
    );
  }
}

// Walk the PR-only chain from the unique merge base. Git objects are data only.
function git(...args) {
  return execFileSync("git", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 15000,
  });
}

export function history(base, head, run = git) {
  requireData(
    [base, head].every((s) => /^[a-f0-9]{40}$/.test(s)),
    "invalid-sha",
  );
  const start = run("merge-base", "--all", base, head).trim();
  requireData(/^[a-f0-9]{40}$/.test(start), "ambiguous-merge-base");
  let previous = start;
  const commits = run("rev-list", "--reverse", "--parents", start + ".." + head)
    .trim()
    .split("\n")
    .map((line) => {
      const [sha, parent, ...other] = line.split(" ");
      requireData(parent === previous && !other.length, "nonlinear-history");
      const paths = run(
        "diff-tree",
        "--no-commit-id",
        "-r",
        "--no-renames",
        "--name-only",
        "-z",
        parent,
        sha,
      )
        .split("\0")
        .filter(Boolean);
      previous = sha;
      return { sha, parent, paths };
    });
  requireData(previous === head, "incomplete-history");
  function read(sha, path) {
    const entry = run("ls-tree", sha, "--", path);
    if (!entry) return null;
    requireData(
      entry.startsWith("100644 blob "),
      "invalid-document-mode " + path,
    );
    return run("cat-file", "blob", sha + ":" + path);
  }
  return { start, commits, read };
}

export function verifyPlanning(policy, load = history) {
  if (policy.planning === "limited-change") return { required: false };
  const { start, commits, read } = load(
    policy.pr.baseRefOid,
    policy.pr.headRefOid,
  );
  const documents = requirements(
    policy,
    commits.flatMap((c) => c.paths),
  );
  const names = documents.map(([path]) => path);
  // Conservatively treat every change outside the required documents as implementation.
  const first = commits.find((c) =>
    c.paths.some((path) => !names.includes(path)),
  );
  requireData(first, "no-implementation-commit");
  for (const [path, sections] of documents) {
    requireData(read(start, path) === null, "preexisting-document " + path);
    validateDocument(
      read(first.parent, path),
      path,
      sections,
      policy.issue.number,
    );
    validateDocument(
      read(policy.pr.headRefOid, path),
      path,
      sections,
      policy.issue.number,
    );
  }
  return {
    required: true,
    documents: names,
    plannedAt: first.parent,
    firstImplementation: first.sha,
  };
}
