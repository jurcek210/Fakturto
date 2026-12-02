import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = realpathSync(fileURLToPath(new URL("../..", import.meta.url)));

function report(messages) {
  if (!messages.length) return;
  console.log(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PostToolUse",
      additionalContext: messages.join("\n\n").slice(0, 8000),
    },
  }));
}

function inside(parent, child) {
  const path = relative(parent, child);
  return path !== "" && path !== ".." && !path.startsWith(".." + sep) && !isAbsolute(path);
}

try {
  const event = JSON.parse(readFileSync(0, "utf8").replace(/^\uFEFF/, ""));
  const input = event.tool_input ?? {};
  const cwd = resolve(event.cwd ?? root);
  const paths = [];
  if (typeof input.file_path === "string") paths.push(input.file_path);
  if (typeof input.command === "string" && input.command.startsWith("*** Begin Patch")) {
    for (const match of input.command.matchAll(/^\*\*\* (?:Add File: |Update File: |Move to: )([^\r\n]+)$/gm)) {
      paths.push(match[1]);
    }
  }

  const files = { frontend: new Set(), backend: new Set() };
  for (const path of paths) {
    const absolute = resolve(cwd, path);
    const repoPath = relative(root, absolute).split(sep).join("/");
    const match = /^(frontend|backend)\/src\/(?!generated\/).+\.tsx?$/i.exec(repoPath);
    if (!match || !existsSync(absolute)) continue;
    const pkg = match[1].toLowerCase();
    const file = realpathSync(absolute);
    if (inside(resolve(root, pkg, "src"), file) && statSync(file).isFile()) {
      files[pkg].add(file);
    }
  }

  const messages = [];
  for (const [pkg, targets] of Object.entries(files)) {
    if (!targets.size) continue;
    const cwd = resolve(root, pkg);
    const eslint = resolve(cwd, "node_modules/eslint/bin/eslint.js");
    if (!existsSync(eslint)) {
      messages.push(pkg + ": lokalni ESLint manjka. Namesti odvisnosti z npm ci.");
      continue;
    }
    const result = spawnSync(process.execPath, [eslint, "--", ...targets], {
      cwd,
      encoding: "utf8",
      timeout: 20000,
      windowsHide: true,
    });
    const details = [result.error?.message, result.stdout?.trim(), result.stderr?.trim()]
      .filter(Boolean).join("\n").slice(0, 3500);
    messages.push(pkg + ": ESLint za " + targets.size + " datotek, " +
      (result.status === 0 ? "brez napak" : "preverjanje ni uspelo") +
      (details ? "\n" + details : ""));
  }
  report(messages);
} catch (error) {
  report(["ESLint hook: " + error.message]);
}
