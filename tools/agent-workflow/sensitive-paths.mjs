// Repository-relative Git paths. Match whole names and directory boundaries.
const sensitive = [
  // CI, agent instructions, MCP and policy code.
  /^(?:\.github|\.agents|\.codex|mcp-server|tools\/(?:agent-workflow|agent-security|quality))\//i,
  /(?:^|\/)(?:AGENTS\.md|CODEOWNERS|\.mcp\.json|\.vscode\/mcp\.json|\.mega-linter\.yml|\.semgrep\.yml|\.semgrepignore|\.jscpd\.json|eslint\.config\.\w+)$/i,
  // Access checks also live in route handlers and the React router.
  /^backend\/src\/(?:middleware|routes)\//i,
  /^backend\/src\/(?:access|app|config|db|server|registrationQuota|userInvitations|invoiceArchive|invoiceArchiveCsv|invoiceStatus|storage|upload)\.ts$/i,
  /^frontend\/src\/(?:auth|main|Layout|components\/(?:RequireAuth|HomeRedirect)|pages\/(?:Login|Register|UserInvitations)Page)\.tsx$/i,
  // Schema, migrations, seeds and database configuration.
  /^backend\/prisma\//i,
  /(?:^|\/)prisma\.config\.ts$/i,
  // Credentials, deployment, builds and dependency resolution.
  /(?:^|\/)(?:\.env(?:\..*)?|\.npmrc|\.aws|secrets?|credentials?)(?:[./]|$)/i,
  /\.(?:pem|key|pfx|p12)$/i,
  /(?:^|\/)(?:Dockerfile(?:\..*)?|\.dockerignore|(?:docker-)?compose(?:\.[\w-]+)?\.ya?ml|vercel\.json|render\.ya?ml|vite\.config\.ts)$/i,
  /(?:^|\/)(?:package(?:-lock)?\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|requirements\.txt|pyproject\.toml)$/i,
];

function checkPath(path) {
  if (
    typeof path !== "string" ||
    /[\\:\p{Cc}]/u.test(path) ||
    path.split("/").some((part) => !part || /[. ]$/.test(part))
  ) {
    throw new TypeError("invalid-path");
  }
  return sensitive.some((pattern) => pattern.test(path));
}

export function sensitivePaths(files, changedFiles) {
  if (!Array.isArray(files) || !files.length || files.length !== changedFiles) {
    throw new TypeError("incomplete-diff");
  }
  const seen = new Set();
  const matches = new Set();
  for (const file of files) {
    if (
      !["added", "modified", "removed", "renamed", "copied"].includes(
        file?.status,
      ) ||
      seen.has(file.filename)
    ) {
      throw new TypeError("invalid-change");
    }
    seen.add(file.filename);
    if (checkPath(file.filename)) matches.add(file.filename);
    if (
      ["renamed", "copied"].includes(file.status) ||
      Object.hasOwn(file, "previous_filename")
    ) {
      if (checkPath(file.previous_filename))
        matches.add(file.previous_filename);
    }
  }
  return [...matches].sort();
}
