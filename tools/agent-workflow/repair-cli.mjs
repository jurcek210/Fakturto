import { appendFileSync } from "node:fs";
import { client } from "./repair-api.mjs";
import { control } from "./repair.mjs";
import { requireData } from "./github.mjs";

const env = process.env;
const mode = process.argv[2] ?? "preview";
const live = mode !== "preview";
const api = client(env.GITHUB_REPOSITORY, live ? env.GITHUB_SHA : undefined);
if (live)
  requireData(
    /^[a-f0-9]{40}$/.test(env.GITHUB_SHA) &&
      env.GITHUB_REF === "refs/heads/main" &&
      env.GITHUB_RUN_ATTEMPT === "1" &&
      env.AGENT_AUTOMATION_ENABLED === "true" &&
      env.GITHUB_WORKFLOW_REF ===
        env.GITHUB_REPOSITORY +
          "/.github/workflows/agent-repair.yml@refs/heads/main",
    "live-disabled",
  );

function targets() {
  if (live) return JSON.parse(env.TARGETS);
  if (env.PR) return [{ number: Number(env.PR) }];
  return api.open().map((number) => ({ number }));
}

const next = [];
const batch = targets();
requireData(
  new Set(batch.map((t) => t.number)).size === batch.length,
  "duplicate-pr",
);
for (const target of batch) {
  const { number, sha, slot, issue } = target;
  requireData(Number.isSafeInteger(number) && number > 0, "invalid-pr");
  if (live) requireData(/^[0-9a-f]{40}$/.test(sha), "invalid-sha");
  try {
    const result = control(api, number, {
      mode,
      runId: Number(env.GITHUB_RUN_ID),
      enabled: true,
      expected: sha,
      slot,
      issue,
    });
    console.log(JSON.stringify(result));
    if (["reserve", "escalate", "reserved", "launch"].includes(result.decision))
      next.push({
        number,
        issue: result.issue,
        sha: result.sha,
        slot: result.slot,
      });
    if (mode === "verify") {
      requireData(result.decision === "verified", "dispatch-blocked");
      const signals = [...result.review.failed];
      if (result.review.ai === "negative") signals.push("pullfrog-approval");
      appendFileSync(env.GITHUB_OUTPUT, "signals=" + signals.join(", ") + "\n");
    }
  } catch (error) {
    console.error("PR #" + number + " blocked:", error.message);
    process.exitCode = 1;
  }
}
if (env.GITHUB_OUTPUT)
  appendFileSync(env.GITHUB_OUTPUT, "targets=" + JSON.stringify(next) + "\n");
