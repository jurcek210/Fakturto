import { validatePr } from "./validate-pr.mjs";
import { verifyPlanning } from "./planning.mjs";
import { requireData } from "./github.mjs";
import { pathToFileURL } from "node:url";

const guidance = {
  "expected-one-issue": "Poveži natanko en issue prek Closes #<številka>.",
  "duplicate-or-inconsistent-pr":
    "Preveri vse odprte PR-je, ki zapirajo isti issue.",
  "missing-or-disabled-type": "Preveri razpoložljivost in izbrani tip issueja.",
  "invalid-type": "Izberi Bug, Task ali Feature.",
  "invalid-size": "Izberi natanko eno oznako size:small ali size:large.",
  paused: "Oznaka agent:paused ustavlja avtomatizacijo.",
  "expected-one-feature-directory":
    "Uporabi eno novo mapo docs/specs/NNN-ime/.",
  "missing-document":
    "Dokument je obvezen pred prvo spremembo izvedbe in na zadnjem SHA.",
  "wrong-issue": "Preveri samostojno vrstico Issue: #<številka>.",
  "missing-section": "Izpolni zahtevani razdelek z naslovom druge ravni.",
  "nonlinear-history":
    "Vrstnega reda pri združitvenem commitu ni mogoče potrditi.",
};

export function checkPr(env, validate = validatePr, verify = verifyPlanning) {
  const result = validate(env.GITHUB_REPOSITORY, Number(env.PR));
  requireData(result.pr.headRefOid === env.EXPECTED_HEAD, "stale-head");
  requireData(result.pr.baseRefOid === env.EXPECTED_BASE, "stale-base");
  if (result.status === "not-applicable")
    return { status: result.status, kind: result.kind };
  requireData(result.status === "validated", result.reason ?? result.status);
  const { type, size, issue, requiresHuman, needsHuman, sensitivePaths } =
    result;
  return {
    status: "validated",
    issue: issue.number,
    type,
    size,
    requiresHuman,
    needsHuman,
    sensitivePaths,
    planning: verify(result),
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    console.log(JSON.stringify(checkPr(process.env), null, 2));
  } catch (error) {
    const reason =
      error.status !== undefined ? "git-history-unavailable" : error.message;
    console.error(
      "agent-policy: " + JSON.stringify(reason),
      guidance[reason.split(" ")[0]] ?? "",
    );
    process.exitCode = 1;
  }
}
