"""Offline Cisco Skill Scanner gate. Emit only allowlisted report fields."""
import json
import re
import subprocess
import sys
from collections import Counter
from importlib.metadata import version
from pathlib import Path

VERSION = "2.3.4"
REQUIRED = {"add-api-endpoint", "compliance-review", "write-tests"}
ANALYZERS = {"static_analyzer", "bytecode", "pipeline", "correlation"}
LEVELS = {"INFO", "LOW", "MEDIUM", "HIGH", "CRITICAL"}


def require(condition):
    if not condition:
        raise ValueError("Incomplete or invalid scan")


def inventory(root):
    names = set()
    for folder in root.iterdir():
        require(not folder.is_symlink() and folder.is_dir())
        require(re.fullmatch(r"[a-zA-Z0-9_-]+", folder.name))
        skill = folder / "SKILL.md"
        require(list(folder.iterdir()) == [skill] and not skill.is_symlink() and skill.is_file())
        require(0 < skill.stat().st_size <= 256000)
        names.add(folder.name)
    require(REQUIRED <= names)
    return names


def evaluate(data, root, names):
    summary = data["summary"]
    rows = data["results"]
    require(len(rows) == len(names) == summary["total_skills_scanned"])
    counts = Counter()
    results = {}
    safe = 0
    for row in rows:
        name = row["skill_name"]
        require(name in names and name not in results and row["skill_path"] == str(root / name))
        require(ANALYZERS <= set(row["analyzers_used"]) and not row.get("error"))
        require(type(row["is_safe"]) is bool and row["findings_count"] == len(row["findings"]))
        safe += row["is_safe"]
        results[name] = []
        for finding in row["findings"]:
            rule, level = finding["rule_id"], finding["severity"]
            require(level in LEVELS and re.fullmatch(r"[A-Za-z0-9_.:-]{1,160}", rule))
            counts[level] += 1
            results[name].append({"rule": rule, "severity": level})
    require(summary["safe_skills"] == safe and summary["total_findings"] == counts.total())
    require(summary["findings_by_severity"] == {k.lower(): counts[k] for k in LEVELS})
    status = "findings" if safe != len(names) or counts.total() != counts["INFO"] else "clean"
    return {"status": status, "skills": results, "counts": dict(counts)}


def main(root):
    report = {"version": VERSION, "status": "error", "reason": "inventory"}
    try:
        names = inventory(root)
        report["expected"] = sorted(names)
        report["reason"] = "scanner"
        require(version("cisco-ai-skill-scanner") == VERSION)
        result = subprocess.run(
            ["skill-scanner", "scan-all", str(root), "--format", "json"],
            stdin=subprocess.DEVNULL, capture_output=True, timeout=240, check=False)
        report["exit_code"] = result.returncode
        report["reason"] = "invalid-or-incomplete-response"
        report.update(evaluate(json.loads(result.stdout), root, names))
        report.pop("reason")
        if result.returncode:
            report.update(status="error", reason="scanner-exit")
    except subprocess.TimeoutExpired:
        report["reason"] = "timeout"
    except (OSError, ImportError, ValueError, TypeError, KeyError, AttributeError):
        pass  # Keep the failing stage. Scanner output can contain private text.
    print(json.dumps(report, indent=2, sort_keys=True))
    return int(report["status"] != "clean")


if __name__ == "__main__":
    sys.exit(main(Path(sys.argv[1]).absolute()))
