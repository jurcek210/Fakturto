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
| `.agents/skills/add-api-endpoint/SKILL.md`, `.agents/skills/write-tests/SKILL.md` | Isti statični vzorci in Snyk pri internih PR |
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

## Snyk

Uporabljamo [Snyk Agent Scan 0.7.4](https://pypi.org/project/snyk-agent-scan/)
in [uradni opis CLI](https://github.com/snyk/agent-scan/blob/main/docs/cli-reference.md).
Codexov TOML je podprt za odkrivanje MCP, vendar lahko pregled naveže
stik z oddaljenim strežnikom. Zato Snyku ne podamo TOML ali drugih
konfiguracij. Način `--ci` v tej izdaji zahteva dovoljenje za zaganjanje
strežnikov in ga ne uporabljamo. Guard se ne namešča.

`agent-snyk` teče po uspešnem statičnem pregledu na ločenem runnerju
za interne PR brez Dependabota. Iz navadnih Gitovih objektov kopira samo
`.agents/skills/<ime>/SKILL.md` v namensko začasno mapo `skills`.
Uporablja prazno začasno domačo mapo, zaprti standardni vhod in izrecno
pot. Ne izvaja hookov, npm skript ali strežnikov. Vsebina skillov se
pošlje v analizo Snyku. Pred vklopom potrdi, da je to dovoljeno za projekt.

Ukaza v CI sta

```sh
python -I -m pip install --only-binary=:all: snyk-agent-scan==0.7.4
snyk-agent-scan scan --json --show-analysis-results "$ISOLATED_SKILLS_DIR"
```

Drugi ukaz ponazarja klic iz Pythonovega subprocess. Pot mora biti
neprazna in kazati na pripravljeno mapo. Workflow ne zažene pregleda
brez ciljev. Manjkajoč žeton, napaka API, neuspešen ukaz, nepopolna
pokritost, prisotnost strežnikov ali neprazen indeks tveganja pomenijo
neuspeh. Surov odgovor in stderr se ne objavita.

V GitHubu odpri **Settings → Secrets and variables → Actions → New repository secret**.
Vnesi ime `SNYK_TOKEN` in v polje Secret prilepi veljaven Snykov API
žeton z dostopom do Agent Scan. Ne pošiljaj ga v klepet in ne shranjuj
ga v repozitorij. Žeton prejme le korak analize. Pri forkih in Dependabotu
se opravi samo statični pregled. Za interne veje z dostopom do skrivnosti
omeji pravico pisanja na zaupanja vredne sodelavce.

## Poročila in komentarji

Ob uspehu ali neuspehu se razpoložljiva poročila hranijo 60 dni.
`agent-static-<poskus>` vsebuje imena datotek in oznake kršitev.
`agent-snyk-<poskus>` vsebuje različico, stanje (`clean`, `findings`,
`missing-token` ali `error`) in ob veljavnem odzivu število tveganj
za vsak skill. Preskočen pregled nima svojega artefakta.

[Ločeno komentiranje](../../.github/workflows/agent-security-comment.yml)
uporablja `workflow_call` za interne PR in `workflow_run` iz privzete
veje za forke in Dependabota. Komentator ima `actions: read` in
`pull-requests: write`. Uporabi samo stanja opravil in povezave iz
GitHub API, brez prevzema kode ali prenosa artefaktov. Preveri vejo,
repozitorij in SHA odprtega PR ter posodobi obstoječi komentar bota
z oznako `<!-- fakturto-agent-security -->`.

## Lokalna preverjanja

Iz korena projekta s Python 3.11 ali novejšim

```sh
python -I tools/agent-security/check.py
python -I tools/agent-security/test_check.py
python -I tools/agent-security/test_snyk.py
actionlint .github/workflows/*.yml
```

Preizkus prepoznave na Linuxu z nameščeno izdajo 0.7.4 in tremi
pregledanimi datotekami SKILL.md, brez žetona in omrežja

```sh
snyk-agent-scan inspect --json /skills
```

Na dan 19. 12. 2026 je lokalna statična analiza pregledala 10 datotek
brez ugotovitev. Negativni preizkusi so zaznali vseh 9 namernih kršitev.
Simulacija filtrov je vključila 11 relevantnih in izločila 6 nepovezanih
poti. Preizkus komentiranja s simuliranim API je potrdil ustvarjanje,
posodobitev in preskok zastarelega SHA. Izolirani `inspect` je v mapi
`/skills` prepoznal oba skilla in nič strežnikov. Pri ločenih argumentih
SKILL.md je JSON ohranil samo en vnos. Dejanska analiza tveganj Snyk
in objava prek GitHub Actions še nista potrjeni.

## Diagnostika Snyk 0.7.4

Izolirani `inspect` je 20. 12. 2026 prepoznal add-api-endpoint, compliance-review
in write-tests ter nič strežnikov. Pričakovana imena v workflowu izvirajo iz
imen map v drevesu Git na SHA pull requesta. Vsi trije vnosi morajo biti
prisotni natanko enkrat. Prepoznava sama ne potrdi odsotnosti tveganj.

Korak izpiše omejeno poročilo in ga shrani v snyk.json. Polje `exit_code`
je koda procesa skenerja, kadar se ta zaključi. Korak uspe samo za `clean`.
Način `--ci` v tej izdaji zahteva odobritev zagona MCP, zato preverjamo JSON
in izhodno kodo sami. Tudi pri kodi 0 lahko odgovor vsebuje napake ali tveganja.

- `findings` pomeni zaznana tveganja. `risks` šteje neprazne indekse po skillih.
- `error` pomeni nezanesljiv ali nepopoln pregled. Preveri tudi `risks`,
  saj lahko delni rezultat že vsebuje ugotovitve. `cli-failure` označuje
  neničelno kodo pri razčlenjenem odgovoru.
- `path-*` in `skill-*` označita napako poti ali skilla. Med razlogi so
  `unauthorized`, `rate-limit`, `scope-too-large` in splošni `scanner-error`.
- `coverage-mismatch` zahteva primerjavo expected, received in missing.
  `empty-output`, `invalid-json`, `invalid-schema` in `timeout` ne potrjujejo skladnosti.
- `missing-token` zahteva preverjanje razpoložljivosti skrivnosti v Actions.
  Nikoli ne izpisuj vrednosti, surovega odgovora, stderr ali sledi izjem.

Testi v test_snyk.py uporabijo drevo HEAD in simulirane odzive CLI.
Za potrditev dejanskega oblačnega rezultata je potreben nov zagon na SHA
s popravkom. Ponovitev starega zagona uporablja staro diagnostiko.
