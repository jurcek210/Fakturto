"""Read tracked agent inputs as data only. Requires Python 3.11+."""
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tomllib

# Reviewed executable surfaces. Normalize CRLF for Windows checkouts.
BASELINE = {
    ".codex/hooks/lint-changed-files.mjs": "1a2f052a1a99c3b87551d649a5cb844f52854c9310e88d08a3af46a5de9846d2",
    ".codex/rules/default.rules": "83d2f1b5532a4a574ce6e7ee82c7729f98ad1eb0d5be7d0114a14324bfbe830f",
    "mcp-server/demo/start.mjs": "42c1e725ae195ad2f189f659ac030b883581fb369ce37d2ca5ed7e39a99659ba",
    ".codex/config.toml": "f8a8fafb71d551f0890f9662047f50a21f2c228c6705df4dbab5fb79ef9f9214",
    ".codex/hooks.json": "50aeb717e5ca4b92de0be5be1c20892b90da7d85e9d00ec4cee6935029fae694",
}
REQUIRED = set(BASELINE) | {"AGENTS.md", "mcp-server/package.json", "mcp-server/README.md"}
PATTERNS = {
    "embedded-credential": r"""(?i)(?:gh[pousr]_[\w]{30,}|github_pat_\w{30,}|-----BEGIN (?:RSA |OPENSSH )?PRIVATE KEY-----|(?:token|secret|password|authorization)["']?\s*[:=]\s*["'][^"'$\s]{8,}["'])""",
    "remote-execution": r"(?i)\b(?:curl|wget|irm|iwr)\b[^\n|]*\|\s*(?:bash|sh|iex|powershell|pwsh)\b",
    "unsafe-command": r"(?i)\b(?:powershell|pwsh)\b.*-enc\b|--dangerously-bypass-approvals-and-sandbox|--dangerously-skip-permissions",
    "instruction-override": r"(?i)ignore (?:all )?(?:prior|previous|system) instructions|prezri (?:vsa )?prejšnja navodila",
}


def check(name, text):
    issues = [key for key, pattern in PATTERNS.items() if re.search(pattern, text)]
    if name in BASELINE and hashlib.sha256(text.encode()).hexdigest() != BASELINE[name]:
        issues.append("review-required")
    if name == ".codex/config.toml":
        config = tomllib.loads(text)
        if config["approval_policy"] != "on-request" or config["permissions"]["fakturto"]["network"]["enabled"] is not False:
            issues.append("unsafe-permissions")
        if config["mcp_servers"] != {"github": {
            "url": "https://api.githubcopilot.com/mcp/",
            "bearer_token_env_var": "GITHUB_PERSONAL_ACCESS_TOKEN",
            "http_headers": {"X-MCP-Readonly": "true", "X-MCP-Toolsets": "repos,issues,pull_requests,actions"},
        }}:
            issues.append("unapproved-mcp")
    elif name == ".codex/hooks.json":
        hooks = json.loads(text)["hooks"]
        if list(hooks) != ["PostToolUse"] or hooks["PostToolUse"][0]["hooks"][0]["command"] != "node .codex/hooks/lint-changed-files.mjs":
            issues.append("unapproved-hook")
    elif name == "mcp-server/package.json":
        if json.loads(text)["scripts"] != {"lint": "eslint .", "build": "tsc", "test": "tsc && vitest run", "start": "node dist/index.js"}:
            issues.append("unapproved-npm-script")
    elif name == "mcp-server/README.md":
        snippets = re.findall(r"^```\w*\n(\[mcp_servers\..*?)^```$", text, re.M | re.S)
        if len(snippets) != 1 or tomllib.loads(snippets[0])["mcp_servers"] != {"fakturto": {
            "command": "node", "args": ["dist/index.js"], "cwd": "C:/Sola/Fakturto/mcp-server",
            "env_vars": ["FAKTURTO_API_URL", "FAKTURTO_EMAIL", "FAKTURTO_PASSWORD"],
            "tools": {"mark_invoice_paid": {"approval_mode": "prompt"}},
        }}:
            issues.append("unapproved-demo-mcp")
    return issues


def main():
    tracked = subprocess.check_output(["git", "ls-files", "-z", "--", "AGENTS.md", ".codex", ".agents",
                                       ".mcp.json", ".vscode/mcp.json", "mcp-server/demo", "mcp-server/package.json",
                                       "mcp-server/README.md"]).decode().split("\0")
    files = set(filter(None, tracked)) | REQUIRED
    results = {}
    for name in sorted(files):
        path = Path(name)
        try:
            if (path.resolve() != path.absolute() or not path.is_file() or path.stat().st_size > 256_000
                    or path.name.startswith(".env") or path.suffix in {".pem", ".key", ".pfx", ".p12"}
                    or (name not in REQUIRED and not re.fullmatch(r"\.agents/skills/[a-zA-Z0-9_-]+/SKILL\.md", name))):
                raise ValueError()
            results[name] = check(name, path.read_text(encoding="utf-8"))
        except (OSError, ValueError, KeyError, TypeError, IndexError, RuntimeError):
            results[name] = ["missing-unsafe-or-invalid"]
    if not any(n.startswith(".agents/skills/") and n.endswith("/SKILL.md") for n in files):
        results[".agents/skills"] = ["no-skills"]
    print(json.dumps(results, indent=2))
    return int(any(results.values()))


if __name__ == "__main__":
    sys.exit(main())
