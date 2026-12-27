import { appendFileSync } from "node:fs";
import { requireData } from "./github.mjs";
import { client } from "./repair-api.mjs";
import { inspect, mergeOne } from "./merge.mjs";

const env = process.env;
const repo = env.GITHUB_REPOSITORY;
const mode = process.argv[2];
const live = mode !== "preview";
const api = client(repo, live ? env.GITHUB_SHA : undefined);
requireData(["preview", "status", "merge"].includes(mode), "bad-mode");
if (live) {
  requireData(
    env.GITHUB_REF === "refs/heads/main" &&
      /^[a-f0-9]{40}$/.test(env.GITHUB_SHA) &&
      env.GITHUB_WORKFLOW_REF ===
        repo + "/.github/workflows/agent-repair.yml@refs/heads/main" &&
      env.DRY_RUN === "false",
    "untrusted-run",
  );
}

async function submit(number, sha) {
  const response = await fetch(
    "https://api.github.com/repos/" + repo + "/pulls/" + number + "/merge",
    {
      method: "PUT",
      redirect: "error",
      headers: {
        Authorization: "Bearer " + env.MERGE_TOKEN,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ sha, merge_method: "merge" }),
    },
  );
  requireData(
    response.ok && (await response.json()).merged === true,
    "merge-rejected",
  );
}

if (mode === "merge") {
  requireData(
    env.AGENT_AUTOMATION_ENABLED === "true" &&
      env.GITHUB_RUN_ATTEMPT === "1" &&
      ["schedule", "workflow_dispatch"].includes(env.GITHUB_EVENT_NAME) &&
      env.MERGE_TOKEN,
    "merge-disabled",
  );
  await mergeOne(api, JSON.parse(env.TARGET), submit);
} else {
  requireData(!env.PR || /^[1-9]\d*$/.test(env.PR), "invalid-pr");
  const candidates = inspect(api, { number: Number(env.PR), publish: live });
  // A merge advances main. Re-evaluate the next candidate on the next cycle.
  if (live && candidates.length)
    appendFileSync(
      env.GITHUB_OUTPUT,
      "target=" + JSON.stringify(candidates[0]) + "\n",
    );
}
