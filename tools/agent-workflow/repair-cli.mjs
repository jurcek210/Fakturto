import { appendFileSync } from "node:fs";
import { client } from "./repair-api.mjs";
import { processBatch } from "./repair.mjs";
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

try {
  const { next, signals } = processBatch(
    api,
    targets(),
    { mode, runId: Number(env.GITHUB_RUN_ID), enabled: true },
    (result) => console.log(JSON.stringify(result)),
  );
  if (env.GITHUB_OUTPUT) {
    if (signals.length)
      appendFileSync(env.GITHUB_OUTPUT, "signals=" + signals.join(", ") + "\n");
    appendFileSync(env.GITHUB_OUTPUT, "targets=" + JSON.stringify(next) + "\n");
  }
} catch (error) {
  const reason = /^[a-z-]+$/.test(error.message)
    ? error.message
    : "controller-error";
  console.error("Agent repair failed: " + reason);
  process.exitCode = 1;
}
