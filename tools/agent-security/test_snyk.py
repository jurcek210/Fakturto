"""Offline regression tests of the exact isolated Python step, with synthetic CLI responses."""
import contextlib
import io
import json
import os
from pathlib import Path
import subprocess
import tempfile
import textwrap
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
WORKFLOW = (ROOT / ".github/workflows/agent-security-scan.yml").read_text(encoding="utf-8")
STEP = textwrap.dedent(WORKFLOW.split("shell: python -I {0}\n        run: |\n", 1)[1]
                       .split("      - uses:", 1)[0])
NAMES = ["add-api-endpoint", "compliance-review", "write-tests"]


class ScanTest(unittest.TestCase):
    def setUp(self):
        self.items = [{"name": n, "risk_indexes": {}} for n in reversed(NAMES)]
        self.path = {"skill_risks": self.items, "server_risks": []}

    def run_step(self, status, code=0, raw=None, token="test-marker", timeout=False):
        if raw is None:
            raw = json.dumps({"scan_path_responses": [self.path]}).encode()

        # Use the real Git tree and Git blob reads. Only substitute the scanner process.
        real_run = subprocess.run
        def run(args, **kwargs):
            if args[0] == "git":
                return real_run(["git", "-C", ROOT, *args[3:]], **kwargs)
            self.assertEqual(args[:-1], ["snyk-agent-scan", "scan", "--json", "--show-analysis-results"])
            self.assertEqual(sorted(p.parent.name for p in Path(args[-1]).glob("*/SKILL.md")), NAMES)
            if timeout:
                raise subprocess.TimeoutExpired(args, 240)
            return subprocess.CompletedProcess(args, code, raw, b"test-marker")

        output = io.StringIO()
        with tempfile.TemporaryDirectory() as tmp, contextlib.chdir(tmp), contextlib.redirect_stdout(output), \
                patch.dict(os.environ, {"GITHUB_WORKSPACE": str(ROOT.parent), "SNYK_TOKEN": token}), \
                patch.object(subprocess, "run", run):
            with self.assertRaises(SystemExit) as caught:
                exec(STEP, {})
            artifact = Path("snyk.json").read_text()
            self.assertNotIn("test-marker", artifact)
        self.assertEqual(caught.exception.code, int(status != "clean"))
        self.assertNotIn("test-marker", output.getvalue())
        report = json.loads(artifact)
        self.assertEqual(report["status"], status)
        return report

    def test_complete_reordered(self):
        self.assertEqual(self.run_step("clean")["risks"], dict.fromkeys(NAMES, 0))

    def test_finding_and_nonzero(self):
        self.items[1]["risk_indexes"] = {"test": {"score": 0}}
        self.assertEqual(self.run_step("findings")["risks"]["compliance-review"], 1)
        report = self.run_step("error", 1)
        self.assertEqual(report["reason"], "cli-failure")
        self.assertEqual(report["risks"]["compliance-review"], 1)

    def test_missing_duplicate_unexpected(self):
        self.items.pop(1)
        self.assertEqual(self.run_step("error")["missing"], ["compliance-review"])
        self.items.append(self.items[0])
        self.assertIn("coverage-mismatch", self.run_step("error")["reason"])
        self.items[-1] = {"name": "test-marker", "risk_indexes": {}}
        self.assertIn("unexpected-name", self.run_step("error")["reason"])

    def test_service_errors_and_secrecy(self):
        self.path["error"] = {"message": "Daily usage limit reached test-marker"}
        self.assertEqual(self.run_step("error")["reason"], "path-rate-limit")
        self.items[0]["error"] = {"message": "Unauthorized. test-marker"}
        self.assertIn("skill-unauthorized", self.run_step("error")["reason"])

    def test_malformed_and_empty(self):
        for raw, reason in [(b"", "empty-output"), (b"test-marker", "invalid-json"), (b"{}", "invalid-schema")]:
            self.assertEqual(self.run_step("error", 2, raw)["reason"], reason)

    def test_timeout_missing_token_and_server(self):
        self.assertEqual(self.run_step("error", timeout=True)["reason"], "timeout")
        self.run_step("missing-token", token="")
        self.path["server_risks"] = [{"name": "test-marker"}]
        self.assertIn("unexpected-server", self.run_step("error")["reason"])


if __name__ == "__main__":
    unittest.main()
