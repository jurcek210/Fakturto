# Varnost razvojnih agentov in MCP

Workflow [Agent Security Scan](../../.github/workflows/agent-security-scan.yml)
se sproži ob PR proti `main`, če sprememba ustreza vsaj eni poti iz
`on.pull_request.paths`. Preveri ves spodnji nabor iz glave PR.
Samostojne spremembe aplikacije, testov, orodij za kakovost ali novega
workflowa ne sprožijo pregleda. Zato tudi PR, ki samo uvede to integracijo,
ne bo samodejno izvedel pregleda. Za preverjanje na GitHubu uporabi npr.
vsebinsko dopolnitev enega od obstoječih skillov.

## Obseg

| Vhod | Preverjanje |
| --- | --- |
| `AGENTS.md` | Statični vzorci za preglasitev navodil, poverilnice, nevarne ukaze in prenos z neposrednim izvajanjem |
| `.agents/skills/add-api-endpoint/SKILL.md`, `.agents/skills/write-tests/SKILL.md`, `.agents/skills/compliance-review/SKILL.md` | Isti statični vzorci in Cisco tudi pri forkih |
| `.codex/config.toml` | TOML, potrjevanje, izklop omrežja, točen nabor strežnikov, URL GitHub MCP, ime okoljske spremenljivke, omejitev na branje in dovoljene skupine orodij |
| `.codex/hooks.json` | JSON, dogodek PostToolUse in odobren ukaz za lokalni ESLint |
| `.codex/hooks/lint-changed-files.mjs`, `.codex/rules/default.rules` | Statični vzorci in primerjava s pregledano vsebino |
| `mcp-server/package.json`, `mcp-server/demo/start.mjs` | Dovoljeni npm ukazi in pregledana vsebina zaganjalnika demo okolja |
| `mcp-server/README.md` | Primer lokalnega MCP v TOML, ukaz, pot, argumenti, imena okoljskih spremenljivk in potrditev plačila |

V repozitoriju je konfiguriran oddaljeni GitHub MCP. Lokalni Fakturto
MCP je opisan v primeru za uporabniški Codex. Uporabniškega profila,
dejanskih poverilnic, lokalnih strežnikov in njihovega vedenja ne pregledujemo.
Implementacija v `mcp-server/src` ostane v obstoječem pregledu izvorne kode.

`agent-static` uporablja Python 3.12 brez dodatnih knjižnic. Skripta bere
sledene datoteke. Zavrnitev povzročijo tudi manjkajoč obvezen vhod,
simbolična povezava, datoteka nad 256.000 bajtov, nepoznan vhod pod
`.codex/`, `.agents/` ali `mcp-server/demo/` in novi konfiguraciji
`.mcp.json` ali `.vscode/mcp.json`, dokler zanju ne dodamo politike.
Pri novem skillu naj se ime v glavi ujema z imenom mape.
Dodatni skripti in priponke zahtevajo ločen pregled pred vključitvijo.
Za forke se preverjevalnik vzame iz osnovnega SHA, zato mora biti
`check.py` pred tem že v osnovni veji.

Za pet datotek v `BASELINE` velja tudi primerjava SHA-256 po normalizaciji
prelomov vrstic. Že sprememba komentarja zahteva ročni pregled in
posodobitev ustreznega odtisa. Odtis potrjuje nespremenjenost glede na
pregledano vsebino. Pravila ne dokazujejo varnosti skript ali odsotnosti
vseh načinov zlorabe navodil. Spremembe preverjevalnika, odtisov in
workflowov morajo pregledati vzdrževalci.

## Cisco AI Defense Skill Scanner

Snyk Agent Scan je po več kot 24 urah še vedno poročal o omejitvi uporabe
`path-rate-limit`. Ker brez odgovora storitve ni bilo mogoče potrditi pregleda,
smo izbrali [Cisco Skill Scanner](https://github.com/cisco-ai-defense/skill-scanner)
in zaklenili [izdajo 2.3.4](https://pypi.org/project/cisco-ai-skill-scanner/2.3.4/).
Zunanji API, plačljiva naročnina in SNYK_TOKEN niso potrebni. Namestitev slike
potrebuje dostop do registra in PyPI. Analiza poteka brez omrežja.

Job `agent-cisco` iz glave PR prebere samo običajne Git datoteke načina 100644
pod `.agents/skills/<ime>/SKILL.md`. Preveri vse tri obvezne skille in vsak
dodaten skill. Pri forkih uporabi cisco.py iz osnovnega SHA. Vsebnik ima
dostop samo za branje do pripravljenih kopij in pregledovalnika. Uporablja
neprivilegiranega uporabnika in začasni prostor v pomnilniku. Navodil, hookov
in strežnikov MCP ne zaganja. Uporabljeni so lokalni analizatorji
static_analyzer (YAML in YARA), bytecode, pipeline in correlation.
Pregled ne vključuje modelov LLM ali preverjanja vedenja med izvajanjem.

Uspeh zahteva popolno ujemanje imen, poti, analizatorjev, števila rezultatov
in povzetka. Vsako tveganje LOW, MEDIUM, HIGH ali CRITICAL oziroma oznaka
`is_safe=false` blokira preverjanje. INFO se zabeleži. Napačen JSON, časovna
omejitev, manjkajoč skill, dvojnik, napaka ali neničelna izhodna koda
povzročijo neuspeh. Sama izhodna koda 0 ni zadosten dokaz varnosti.

## Poročila in komentarji

Ob uspehu ali neuspehu se razpoložljiva poročila hranijo 60 dni.
`agent-static-<poskus>` vsebuje imena datotek in oznake kršitev.
`agent-cisco-<poskus>` vsebuje cisco.json s stanjem clean, findings ali error.
Ob veljavnem odgovoru vključuje še oznake pravil in resnosti po skillih,
brez izsekov navodil, surovega odziva ali dnevnika skenerja.

[Ločeno komentiranje](../../.github/workflows/agent-security-comment.yml)
uporablja `workflow_call` za interne PR in `workflow_run` iz privzete
veje za forke in Dependabota. Komentator ima `actions: read` in
`pull-requests: write`. Uporabi samo stanja opravil in povezave iz
GitHub API, brez prevzema kode ali prenosa artefaktov. Preveri vejo,
repozitorij in SHA odprtega PR ter posodobi obstoječi komentar bota
z oznako `<!-- fakturto-agent-security -->`.

## Lokalna preverjanja

Iz korena projekta v PowerShellu s Python 3.11+ in Dockerjem za Linux

```powershell
python -I tools/agent-security/check.py
python -I tools/agent-security/test_check.py
python -I tools/agent-security/test_cisco.py
actionlint .github/workflows/agent-security-scan.yml .github/workflows/agent-security-comment.yml

"FROM python:3.12-slim`nRUN pip install --no-cache-dir --only-binary=:all: cisco-ai-skill-scanner==2.3.4" | docker build -t fakturto-cisco:2.3.4 -
$opts = @('run','--rm','--network','none','--read-only','--cap-drop','ALL',
  '--security-opt','no-new-privileges','--user','65534:65534',
  '--tmpfs','/tmp:rw,noexec,nosuid,size=256m','-e','HOME=/tmp','-w','/tmp',
  '-v',"${PWD}/.agents/skills:/skills:ro",'-v',"${PWD}/tools/agent-security:/tools:ro",
  'fakturto-cisco:2.3.4','python','-I')
docker @opts /tools/cisco.py /skills
docker @opts /tools/test_cisco.py --integration /skills
```

Lokalni pregled 21. 12. 2026 je preveril 11 konfiguracijskih datotek in
tri skille. Vsak skill je imel eno informativno ugotovitev
`MANIFEST_MISSING_LICENSE`. O licenci odloči vzdrževalec.
Začasni primer z navodilom za preglasitev sistemskih pravil je sprožil
`YARA_prompt_injection_generic` (CRITICAL). CLI je vrnil 0, cisco.py pa 1.
Integracijski test uspe samo, če zazna blokirajočo ugotovitev in zavrnitev.
Preizkus uporablja začasno kopijo in izvornih skillov ne spremeni.
