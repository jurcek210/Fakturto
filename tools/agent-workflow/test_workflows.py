"""Check the workflow event matrix offline without evaluating arbitrary expressions."""
from pathlib import Path
import unittest

import yaml


ROOT = Path(__file__).resolve().parents[2] / ".github/workflows"


def load(name):
    with (ROOT / name).open(encoding="utf-8") as file:
        return yaml.load(file, Loader=yaml.BaseLoader)


CI = load("ci-cd.yml")
POLICY = load("agent-policy.yml")
DEPLOY = {"publish-image", "migrate", "deploy-backend", "deploy-frontend"}
CORE = {"lint", "build", "test"}
EXTRA = {"e2e", "megalinter", "agent-policy-tests"}


def enabled(condition, event, ref):
    if condition is None:
        return True
    if condition == "github.event_name == 'pull_request' || github.event_name == 'merge_group'":
        return event in {"pull_request", "merge_group"}
    if condition == "github.event_name == 'push' && github.ref == 'refs/heads/main'":
        return event == "push" and ref == "refs/heads/main"
    raise AssertionError(condition)


class Workflows(unittest.TestCase):
    def matrix(self, event, ref, expected):
        jobs = CI["jobs"]
        actual = {key for key in CORE | EXTRA | DEPLOY if enabled(jobs[key].get("if"), event, ref)}
        self.assertEqual(actual, expected)

    def test_pull_request(self):
        self.assertEqual(CI["on"]["pull_request"]["branches"], ["main"])
        self.matrix("pull_request", "refs/pull/42/merge", CORE | EXTRA)

    def test_queue_no_deployment_or_comments(self):
        for workflow in [CI, POLICY]:
            self.assertEqual(workflow["on"]["merge_group"]["types"], ["checks_requested"])
        self.matrix("merge_group", "refs/heads/gh-readonly-queue/main/pr-42", CORE | EXTRA)
        for job in ["e2e-comment", "megalinter-comment"]:
            self.assertIn("github.event_name == 'pull_request' &&", CI["jobs"][job]["if"])
            self.assertIn("github.event.workflow_run.event == 'pull_request' &&",
                          load(job + ".yml")["jobs"]["comment"]["if"])

    def test_push(self):
        self.assertEqual(CI["on"]["push"]["branches"], ["main"])
        self.matrix("push", "refs/heads/main", CORE | DEPLOY)
        self.matrix("push", "refs/heads/gh-readonly-queue/main/pr-42", CORE)

    def test_quality_refs(self):
        steps = CI["jobs"]["megalinter"]["steps"]
        env = next(step["env"] for step in steps if "BASE_SHA" in step.get("env", {}))
        for key in ["head", "base"]:
            self.assertEqual(env[key.upper() + "_SHA"],
                "${{ github.event.merge_group." + key + "_sha || github.event.pull_request." + key + ".sha }}")
        self.assertEqual(steps[0]["with"]["ref"], env["HEAD_SHA"])

    def test_candidate_tests_are_separate_and_read_only(self):
        job = CI["jobs"]["agent-policy-tests"]
        self.assertEqual(job["permissions"], {"contents": "read"})
        self.assertNotIn("secrets.", str(job))
        self.assertNotIn("github.token", str(job))
        checkout = next(step for step in job["steps"] if step.get("uses", "").startswith("actions/checkout@"))
        self.assertEqual(checkout["with"]["persist-credentials"], "false")
        self.assertEqual(checkout["with"]["ref"],
                         "${{ github.event.merge_group.head_sha || github.event.pull_request.head.sha }}")
        script = job["steps"][-1]["run"]
        self.assertIn("--network none", script)
        self.assertIn("--read-only", script)
        self.assertIn("node --test 'tools/agent-workflow/*.test.mjs'", script)
        self.assertIn("python -I tools/agent-workflow/test_workflows.py", script)

    def test_read_only_policy_and_queue_rejection(self):
        self.assertEqual(set(POLICY["permissions"].values()), {"read"})
        self.assertEqual(set(POLICY["on"]), {"pull_request", "merge_group"})
        steps = POLICY["jobs"]["policy"]["steps"]
        self.assertEqual(steps[0]["if"], "github.event_name == 'merge_group'")
        self.assertIn("exit 1", steps[0]["run"])
        self.assertEqual(steps[1]["with"]["ref"], "${{ github.event.pull_request.base.sha }}")
        self.assertEqual(steps[1]["with"]["persist-credentials"], "false")
        self.assertIn('"$job_sha" != "$EXPECTED_HEAD"', steps[-1]["run"])
        self.assertIn('"$current" != "$EXPECTED_HEAD"', steps[-1]["run"])


class RepairWorkflow(unittest.TestCase):
    def test_trust_boundary(self):
        config = load("agent-repair.yml")
        self.assertEqual(set(config["on"]), {"workflow_dispatch", "schedule", "issues", "workflow_run"})
        self.assertEqual(config["concurrency"]["cancel-in-progress"], "false")
        jobs = config["jobs"]
        self.assertIn("refs/heads/main", jobs["preview"]["if"])
        for name, job in jobs.items():
            checkout = {"ref": "${{ github.sha }}", "persist-credentials": "false"}
            if name in ("preview", "review-status"):
                checkout["fetch-depth"] = "0"
            self.assertEqual(job["steps"][0]["with"], checkout)
            if name not in ("merge", "review-status"):
                self.assertNotIn("secrets.", str(job))
        self.assertEqual(jobs["merge"]["environment"], "agent-merge")
        self.assertEqual(set(jobs["merge"]["permissions"].values()), {"read"})
        self.assertEqual(jobs["merge"]["steps"][-1]["env"]["MERGE_TOKEN"],
                         "${{ secrets.AGENT_MERGE_TOKEN }}")
        status = jobs["review-status"]
        self.assertEqual(status["environment"], "agent-review")
        self.assertEqual(set(status["permissions"].values()), {"read"})
        issuer, review = status["steps"][-2:]
        self.assertTrue(issuer["uses"].startswith("actions/create-github-app-token@"))
        self.assertEqual(issuer["with"], {
            "client-id": "${{ vars.AGENT_REVIEW_CLIENT_ID }}",
            "private-key": "${{ secrets.AGENT_REVIEW_PRIVATE_KEY }}",
            "permission-statuses": "write"})
        self.assertEqual(review["env"]["REVIEW_TOKEN"], "${{ steps.issuer.outputs.token }}")
        self.assertEqual(review["env"]["REVIEW_APP"], "${{ steps.issuer.outputs.app-slug }}")
        self.assertNotIn("secrets.", str(review))
        self.assertIn("!inputs.dry_run", jobs["review-status"]["if"])
        self.assertEqual(set(jobs["merge"]["needs"]), {"review-status", "preview"})
        self.assertIn("github.event_name == 'schedule'", jobs["preview"]["if"])
        self.assertEqual(set(jobs["preview"]["permissions"].values()), {"read"})
        self.assertNotIn("id-token", jobs["reserve"]["permissions"])
        self.assertEqual(jobs["repair"]["permissions"]["contents"], "read")

    def test_pinned_actions_and_single_use_dispatch(self):
        jobs = load("agent-repair.yml")["jobs"]
        for job in jobs.values():
            for step in job["steps"]:
                if "uses" in step:
                    self.assertRegex(step["uses"], r"^[^@]+@[0-9a-f]{40}$")
        reserve = jobs["reserve"]
        self.assertIn("steps.consume.outputs.targets", reserve["outputs"]["targets"])
        self.assertEqual(reserve["steps"][-1]["id"], "consume")
        self.assertIn("repair-cli.mjs launch", reserve["steps"][-1]["run"])
        self.assertIn("steps.claim.outputs.targets", reserve["steps"][-1]["env"]["TARGETS"])
        repair = jobs["repair"]
        self.assertIn("needs.reserve.outputs.targets", repair["strategy"]["matrix"]["target"])
        self.assertIn("steps.guard.outputs.signals", repair["steps"][-1]["if"])

    def test_no_live_reruns_or_dry_run_writes(self):
        config = load("agent-repair.yml")
        self.assertEqual(config["on"]["workflow_dispatch"]["inputs"]["dry_run"]["default"], "true")
        for name in ("reserve", "repair", "merge"):
            condition = config["jobs"][name]["if"]
            for guard in ("!inputs.dry_run", "github.run_attempt == 1", "AGENT_AUTOMATION_ENABLED"):
                self.assertIn(guard, condition)
        repair = config["jobs"]["repair"]
        self.assertEqual(repair["needs"], "reserve")
        self.assertIn("repair-cli.mjs verify", repair["steps"][-2]["run"])
        self.assertEqual(repair["steps"][-1]["with"]["shell"], "disabled")
        self.assertEqual(repair["steps"][-1]["with"]["push"], "restricted")


if __name__ == "__main__":
    unittest.main()
