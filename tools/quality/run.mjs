import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("../../", import.meta.url)));
const image = "ghcr.io/oxsecurity/megalinter-javascript:v10.2.0";
const git = (...args) =>
  execFileSync("git", args, { encoding: "utf8" }).trimEnd();
const args = process.argv.slice(2);
const full = args[0] === "--all";
if (args.length > 1 || (!full && args[0]?.startsWith("-"))) {
  throw new Error("Uporaba: node tools/quality/run.mjs [--all | origin/main]");
}
const base = full ? null : git("merge-base", args[0] ?? "origin/main", "HEAD");
// Project linters must never receive files outside the selected source set.
const ignore =
  /(^|\/)(\.aws|\.env[^/]*|node_modules|dist|out|build|coverage|generated|uploads|tmp|\.sdk-probe|\.vite|\.cache|\.next|playwright-report[^/]*|test-results[^/]*|blob-report|megalinter-reports)(\/|$)/;
const files = [
  ...new Set([
    ...git(
      ...(full
        ? ["ls-files", "-z"]
        : ["diff", "--name-only", "--diff-filter=ACMRT", "-z", base, "--"]),
    ).split("\0"),
    ...git("ls-files", "--others", "--exclude-standard", "-z").split("\0"),
  ]),
].filter(
  (file) =>
    /\.[cm]?[jt]sx?$/.test(file) &&
    !ignore.test(file) &&
    lstatSync(file, { throwIfNoEntry: false })?.isFile(),
);

if (files.some((file) => /[,\r\n]/.test(file)))
  throw new Error("Nepodprto ime datoteke za MegaLinter.");
console.log(base ?? "Vsa koda", files.length, files.join("\n"));
// Only the temporary worktree is writable. Never mount .git, uploads or credentials.
const reports = process.env.QUALITY_REPORT_DIR;
if (reports) mkdirSync(join(reports, "mega"), { recursive: true });

function writeSummary(vulnerabilities) {
  const folder = join(reports, "mega");
  const { linters } = JSON.parse(
    readFileSync(join(folder, "mega-linter-report.json"), "utf8"),
  );
  const checks = Object.fromEntries(
    linters
      .filter((l) => l.is_active)
      .map((l) => [
        l.name,
        {
          errors: l.total_number_errors,
          passed: l.return_code === 0 && l.status === "success",
        },
      ]),
  );
  let duplication = null;
  if (checks.COPYPASTE_JSCPD) {
    const logs = join(folder, "linters_logs");
    const file = readdirSync(logs).find((name) =>
      name.startsWith("COPYPASTE_JSCPD-"),
    );
    if (file) {
      // The first percentage in the Total row is lines, the second is tokens.
      const match = readFileSync(join(logs, file), "utf8").match(
        /│\s*Total:[^\n%]*?\(([\d.]+)%/,
      );
      if (match) duplication = Number(match[1]);
    }
  }
  const threshold = JSON.parse(readFileSync(".jscpd.json", "utf8")).threshold;
  writeFileSync(
    join(reports, "summary.json"),
    JSON.stringify({ checks, duplication, threshold, vulnerabilities }),
  );
}
const temp = mkdtempSync(join(tmpdir(), "fakturto-quality-"));
const dir = join(temp, "workspace");
try {
  const targets = ["frontend", "backend", "e2e", "mcp-server"].flatMap((pkg) =>
    ["package.json", "package-lock.json"].map((file) => pkg + "/" + file),
  );
  function stage(file) {
    if (!lstatSync(file).isFile())
      throw new Error("Pričakovana je navadna datoteka: " + file);
    const target = join(dir, file);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(file, target);
  }
  for (const file of targets) stage(file);
  const rules = join(temp, "registry");
  mkdirSync(rules);
  const cache = "fakturto-trivy-db:/cache";
  // Online steps have no access to project source code or installed dependencies.
  const docker = (...args) =>
    execFileSync("docker", ["run", "--rm", ...args], { stdio: "inherit" });
  docker(
    "-v",
    cache,
    "--entrypoint",
    "trivy",
    image,
    "fs",
    "--cache-dir",
    "/cache",
    "--download-db-only",
    "--no-progress",
  );
  const trivy = ["--network", "none", "-v", cache, "--entrypoint", "trivy"];
  docker(...trivy, image, "--cache-dir", "/cache", "--version");
  const data = execFileSync(
    "docker",
    [
      "run",
      "--rm",
      ...trivy,
      "-v",
      dir + ":/scan:ro",
      image,
      "fs",
      "--cache-dir",
      "/cache",
      "--skip-db-update",
      "--skip-check-update",
      "--offline-scan",
      "--no-progress",
      "--scanners",
      "vuln",
      "--include-dev-deps",
      "--format",
      "json",
      "/scan",
    ],
    { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 },
  );
  // A clean result must still prove coverage of every npm lockfile.
  const results = JSON.parse(data).Results ?? [];
  if (reports) writeFileSync(join(reports, "trivy.json"), data);
  const vulnerabilities = {
    CRITICAL: 0,
    HIGH: 0,
    MEDIUM: 0,
    LOW: 0,
    UNKNOWN: 0,
  };
  let blocking = false;
  for (const target of targets.filter((path) =>
    path.endsWith("package-lock.json"),
  )) {
    const result = results.find(
      (item) => item.Target === target && item.Type === "npm",
    );
    if (!result) throw new Error("Trivy ni pregledal " + target);
    console.log(target, result.Vulnerabilities?.length ?? 0);
    for (const v of result.Vulnerabilities ?? []) {
      console.log(
        v.PkgName,
        v.InstalledVersion,
        v.VulnerabilityID,
        v.Severity,
        v.FixedVersion || "brez popravka",
      );
      vulnerabilities[v.Severity]++;
      if (["HIGH", "CRITICAL"].includes(v.Severity)) blocking = true;
    }
  }
  // Fetch registry packs without exposing the source tree to the network.
  if (files.length) {
    docker(
      "-v",
      rules + ":/out",
      "--entrypoint",
      "sh",
      image,
      "-ec",
      'for pack in "$@"; do curl --fail --silent --show-error --location --proto =https --retry 2 --max-time 60 "https://semgrep.dev/c/p/$pack" -o "/out/$pack.yml"; test -s "/out/$pack.yml"; done',
      "fetch-rules",
      "javascript",
      "typescript",
      "react",
      "nodejs",
      "expressjs",
      "owasp-top-ten",
    );
  }
  const options = [
    "run",
    "--rm",
    "--network",
    "none",
    "-v",
    dir + ":/tmp/lint",
    "-v",
    cache,
    "-v",
    rules + ":/rules:ro",
    "-e",
    "SEMGREP_ENABLE_VERSION_CHECK=0",
    "-e",
    "SEMGREP_SEND_METRICS=off",
    "-e",
    "MEGALINTER_FILES_TO_LINT=" + [...files, ...targets].join(","),
  ];
  const configs = [
    ".mega-linter.yml",
    ".jscpd.json",
    ".semgrep.yml",
    ".semgrepignore",
    "eslint.config.mjs",
  ];
  for (const pkg of ["frontend", "backend"]) {
    configs.push(pkg + "/eslint.config.js");
    if (!files.length) continue;
    const modules = resolve(pkg, "node_modules");
    if (!lstatSync(modules).isDirectory())
      throw new Error("Manjkajo odvisnosti " + pkg);
    mkdirSync(join(dir, pkg, "node_modules"));
    options.push("-v", modules + ":/tmp/lint/" + pkg + "/node_modules:ro");
  }
  for (const file of new Set([...files, ...configs])) stage(file);
  if (!files.length) options.push("-e", "ENABLE_LINTERS=REPOSITORY_TRIVY");
  if (reports) {
    mkdirSync(join(dir, "megalinter-reports"));
    options.push(
      "-v",
      resolve(reports, "mega") + ":/tmp/lint/megalinter-reports",
      "-e",
      "JSON_REPORTER=true",
    );
  }
  const result = spawnSync("docker", [...options, image], { stdio: "inherit" });
  if (result.error) throw result.error;
  if (reports) writeSummary(vulnerabilities);
  process.exitCode = result.status || (blocking || result.signal ? 1 : 0);
} finally {
  rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
}
