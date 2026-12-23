import { sensitivePaths } from "./sensitive-paths.mjs";

const types = ["bug", "task", "feature"];

function labelNames(labels) {
  if (!Array.isArray(labels)) throw new TypeError("missing-labels");
  return Array.from(labels, (label) => {
    const name = typeof label === "string" ? label : label?.name;
    if (typeof name !== "string" || !name.trim())
      throw new TypeError("invalid-label");
    return name.trim().toLowerCase();
  });
}

function issueType(type, labels, ownerType, typesAvailable) {
  const aliases = labels
    .filter((label) => label.startsWith("type:"))
    .map((label) => label.slice(5));
  if (aliases.length > 1) throw new TypeError("multiple-types");
  // Only an explicit null permits fallback. A missing field may mean a partial response.
  const native =
    type === null && ownerType === "User" && typesAvailable === false
      ? aliases[0]
      : type?.name;
  if (typeof native !== "string" || !types.includes(native.toLowerCase())) {
    throw new TypeError("invalid-type");
  }
  if (aliases.length && aliases[0] !== native.toLowerCase())
    throw new TypeError("conflicting-type");
  return native.toLowerCase();
}

export function classifyIssue(issue, ownerType, typesAvailable) {
  if (!["User", "Organization"].includes(ownerType))
    throw new TypeError("invalid-owner");
  const labels = labelNames(issue?.labels);
  const type = issueType(issue.type, labels, ownerType, typesAvailable);
  const sizes = labels.filter((label) => label.startsWith("size:"));
  if (sizes.length !== 1 || !["size:small", "size:large"].includes(sizes[0])) {
    throw new TypeError("invalid-size");
  }
  const size = sizes[0].slice(5);
  const planning =
    type === "feature"
      ? "spec-plan-tasks"
      : size === "large"
        ? "plan-and-verification"
        : "limited-change";
  return {
    type,
    size,
    planning,
    paused: labels.includes("agent:paused"),
    needsHuman: labels.includes("needs-human"),
  };
}

// Classification only. This function never verifies checks, reviews or merge permission.
export function evaluatePolicy(input) {
  try {
    const { issue, ownerType, prLabels, files, changedFiles } = input ?? {};
    const classification = classifyIssue(
      issue,
      ownerType,
      input?.typesAvailable,
    );
    const labels = [...labelNames(issue.labels), ...labelNames(prLabels)];
    const paths = sensitivePaths(files, changedFiles);
    const paused = labels.includes("agent:paused");
    const needsHuman = labels.includes("needs-human");
    const requiresHuman =
      classification.type === "feature" ||
      classification.size === "large" ||
      needsHuman ||
      paths.length > 0 ||
      labels.includes("sensitive");
    return {
      valid: true,
      ...classification,
      paused,
      needsHuman,
      sensitivePaths: paths,
      requiresHuman,
      autoMergeEligible: !paused && !requiresHuman,
    };
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    return {
      valid: false,
      reason: error.message,
      requiresHuman: true,
      autoMergeEligible: false,
    };
  }
}
