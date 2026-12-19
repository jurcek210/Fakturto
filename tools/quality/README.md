# Lokalni pregled z MegaLinterjem

Iz korena repozitorija uporabi Node.js 22 ali 24, Git in Docker za Linux.
Namesti odvisnosti po obeh obstoječih zaklepnih datotekah. Če sta paketa
že nameščena, začni z zagonom pregledov.

```sh
npm ci --prefix frontend
npm ci --prefix backend
node tools/quality/run.mjs
node tools/quality/run.mjs --all
```

V PowerShellu lahko namesto `npm` uporabiš `npm.cmd`. Ob prvem zagonu
Docker prenese [MegaLinter v10.2.0](https://github.com/oxsecurity/megalinter/releases/tag/v10.2.0)
v različici `ghcr.io/oxsecurity/megalinter-javascript:v10.2.0`.
Za osvežitev baze Trivy in prenos pravil potrebuješ omrežje.
Sam pregled teče brez omrežja. Napaka prenosa ali pregleda pomeni neuspeh.
Podrobnosti so v konzoli. Začasno kopijo in začasna poročila zaganjalnik
po izvedbi odstrani.

## GitHub Actions in obvezno preverjanje

V pravilih zaščite veje `main` izberi **`megalinter`** kot obvezno
statusno preverjanje iz GitHub Actions. Nastavitev v repozitoriju opravi
po prvem zagonu opravila v workflowu `CI/CD Pipeline`. Opravilo za
komentarje je ločeno in ni pogoj za rezultat analize.

Ob PR proti `main` opravilo na Ubuntu z Node.js 22 prevzame izvorni
SHA PR s polno zgodovino. Kot osnovo poda `pull_request.base.sha`.
Zaganjalnik poišče skupnega prednika in pregleda spremembe do glave PR.
Namestitev obeh paketov za ESLint poteka z `npm ci --ignore-scripts`.
Analiza potrebuje le `contents: read`. Napaka ukaza se prek `pipefail`
prenese skozi `tee`. Pri potisku v `main` se opravilo preskoči.

Za vsak poskus se tudi ob napaki naložijo razpoložljiva poročila
s hrambo 60 dni. Preveri, da politika repozitorija dovoljuje 60 dni.

- `megalinter-report-<poskus>` vsebuje dnevnike namestitve in zagona,
  poročilo JSON in dnevnike MegaLinterja, `trivy.json` ter `summary.json`.
- `megalinter-summary-<poskus>` vsebuje samo `summary.json`. Število napak
  je vsota napak izvedenih linterjev. Število ranljivosti se šteje
  posebej po pojavitvah v zaklepnih datotekah. Odstotek podvojenih vrstic
  izhaja iz skupne vrstice dnevnika JSCPD, prag iz `.jscpd.json`.
  Orodje brez ustreznih datotek ima oznako »Ni izvedeno«.
- Za lokalni izvoz nastavi `QUALITY_REPORT_DIR` na novo, prazno mapo
  zunaj repozitorija pred zagonom. Brez nje še vedno velja začasni način.

Komentar za interni PR že ob prvi uvedbi ustvari `megalinter-comment`
prek `workflow_call`. Za PR iz forka se uporabi `workflow_run`, ko je
`.github/workflows/megalinter-comment.yml` na privzeti veji. Komentator
ima samo `actions: read` in `pull-requests: write`. Ne prevzame kode PR.
Iz GitHub API preveri izvor, vejo, SHA in odprt PR ter prebere rezultat
opravila. Iz arhiva v pomnilniku prebere le omejen JSON, iz katerega
prikaže preverjene številke in stanja. Ob manjkajočih ali neveljavnih
podatkih ostane povezava do zagona. Ob ponovitvi posodobi komentar
bota z oznako `<!-- fakturto-megalinter -->`. Komentar E2E ima svojo oznako.

## Obseg pregleda

- Privzeta osnova je skupni prednik `origin/main` in `HEAD`.
  Za drugo osnovo uporabi npr. `node tools/quality/run.mjs HEAD~1`.
  Pred pregledom preveri aktualnost lokalne reference. Če osnova manjka,
  ukaz odpove. Zaganjalnik je ne prenaša sam.
- `git diff --name-only --diff-filter=ACMRT` od osnove do delovne kopije
  zajame spremembe na veji ter pripravljene in nepripravljene spremembe.
  `git ls-files --others --exclude-standard` doda neprezrte nove datoteke.
  Upošteva se trenutna vsebina celih datotek JS in TS, tudi JSX in TSX.
  Izbrisane datoteke in simbolne povezave se izpustijo. Imena z vejico
  ali prelomom vrstice niso podprta. Če ni izvornih sprememb,
  se še vedno izvede Trivy za vse štiri pakete.
- `VALIDATE_ALL_CODEBASE: false` ostane nastavljen. Zaganjalnik poda
  izračunani seznam prek `MEGALINTER_FILES_TO_LINT` in pripravi začasno
  drevo z izbrano kodo ter konfiguracijami. ESLint in Semgrep uporabljata
  `list_of_files`. [JSCPD](https://megalinter.io/10.2.0/descriptors/copypaste_jscpd/)
  uporablja način `project`, zato njegovo mejo določa vsebina drevesa.
  Samostojen zagon Dockerja nad celotnim repozitorijem te omejitve ne zagotovi.
- Pri pregledu sprememb JSCPD ne more odkriti kopije v nespremenjeni
  datoteki. Odstotek velja samo za izbrani nabor in lahko pri majhnih
  spremembah močno niha. Za primerjavo s celotno kodo ali po spremembah
  pravil in konfiguracij uporabi `--all`. Ta način zajame vse sledene
  in neprezrte nove izvorne datoteke.
- Odvisnosti paketov so na voljo samo za branje. Iz pregleda so izvzeti
  generirani odjemalec Prisma, gradnje, predpomnilniki, poročila in drugi
  izhodi iz seznama v `run.mjs`. JSCPD izpusti tudi konfiguracije ESLint,
  ki jih zaganjalnik vedno potrebuje za razreševanje pravil.

## Pravila in izhodišče

MegaLinter v10.2.0 uporablja identifikatorja
[`TYPESCRIPT_ES`](https://megalinter.io/10.2.0/descriptors/typescript_eslint/)
in [`JAVASCRIPT_ES`](https://megalinter.io/10.2.0/descriptors/javascript_eslint/).
Z imenoma `TYPESCRIPT_ESLINT` in `JAVASCRIPT_ESLINT` je poskus na dveh
napačnih datotekah izbral nič datotek in se končal s kodo 0.

Korenski `eslint.config.mjs` uvozi obstoječa flat config modula iz obeh
paketov. Za frontend TS/TSX ohrani pravila React, za preostali TypeScript
uporabi konfiguracijo backenda. Za JS uporabi priporočena pravila in
globale Node.js. Slika ima ESLint 10.13.0, oba lokalna paketa 10.14.0.
Preverjena je bila tudi zaznava pogojnega klica React Hook v TSX.

Skupna pravila obravnavajo nedosegljivo kodo, napačno ravnanje z izjemami,
prazne bloke, komentarje TODO/FIXME in ciklomatsko kompleksnost nad 15.
Neuporabljene spremenljivke preverjajo priporočena pravila JS oziroma TS.
Lokalna pravila v `.semgrep.yml` preverjajo prazne catch bloke tudi s
komentarjem, začasne izjeme »Not implemented« ter preskočene ali izključno
izbrane teste. Ne prepoznajo vseh poljubno preimenovanih testnih funkcij
ali vseh pomensko nedokončanih rešitev.

Na izhodišču `1641b96` je JSCPD 5.4.2 v načinu `mild` pri najmanj 5
vrsticah in 50 žetonih našel 19 ponovitev, 227 od 10.171 vrstic
(2,23 %). Prag 2,5 % daje 0,27 odstotne točke rezerve do naslednje
polovice odstotka. Prekoračitev pomeni napako. Dve začasni enaki
datoteki sta v preizkusu dvignili delež na 16,22 % in povzročili izhod 1.
Po vključitvi zaganjalnika je bila celotna meritev 227 od 10.262 vrstic
(2,21 %). Polni pregled je odkril tudi sedem prekoračitev kompleksnosti
in en prazen catch v `backend/src/invoiceArchive.ts` pri čiščenju arhiva.
Te ugotovitve so ostale aktivne.

## Varnost kode in odvisnosti

Za oba načina uporabi `run.mjs`. Samostojen zagon slike zahteva dodatne
priklope za pravila in bazo. Omrežna koraka nimata dostopa do projektnih
datotek. Zaganjalnik ob izvornih spremembah prenese aktualne pakete
[Semgrep Registry](https://docs.semgrep.dev/running-rules)
`p/javascript`, `p/typescript`, `p/react`, `p/nodejs`, `p/expressjs` in
`p/owasp-top-ten`. Vsebnik jih bere iz `/rules` poleg lokalne
`.semgrep.yml`. Semgrep z `--error` zavrne vsak zadetek, tudi WARNING.
Pravila analizirajo prepoznane vzorce in tokove podatkov. Pri pregledu
sprememb lahko manjkajo povezave z nespremenjenimi datotekami.
Različica slike je določena, vsebina registra in baze se spreminja.

Zaganjalnik osveži bazo Trivy v Dockerjevem nosilcu `fakturto-trivy-db`
in izpiše njeno različico ter čas. V oba pregleda vključi `package.json`
in `package-lock.json` za frontend, backend, e2e in mcp-server ne glede
na Git diff. [Trivy za npm](https://trivy.dev/docs/latest/coverage/language/nodejs/)
določi nameščene različice iz zaklepnih datotek. Možnost
`--include-dev-deps` zajame tudi razvojne odvisnosti. Mape `node_modules`
se ne uporabljajo za ugotavljanje različic.

1. Trivy pregleda samo osem datotek paketov. Zaganjalnik iz poročila JSON
   za vsako zaklepno datoteko izpiše število zadetkov in vse stopnje
   resnosti, različice, identifikatorje ter znane popravke. Manjkajoča
   datoteka ali manjkajoč rezultat za kateri koli paket pomeni napako.
2. [REPOSITORY_TRIVY](https://megalinter.io/latest/descriptors/repository_trivy/)
   v MegaLinterju uporabi isto bazo in vrne napako za HIGH ali CRITICAL.
   Enak prag preveri tudi zaganjalnik. Nižje stopnje ostanejo vidne
   v prvem izpisu. Povzetek MegaLinterja šteje neuspele projektne
   preglede, zato za število CVE uporabi prvi izpis.

Za preverjanje poti do odvisnosti uporabi npr. `npm explain vite --prefix frontend`.
Pri posrednih odvisnostih preveri združljivost nadrejenega paketa.
Pregled ne spreminja različic in ne dokazuje dosegljivosti ranljive kode.

### Kontrolni preizkusi 19. 12. 2026

V začasnem drevesu sta uporaba parametra URL v `eval` in posredovanje
lastnosti komponente v `dangerouslySetInnerHTML` sprožila dve opozorili
in izhod 1. Razvojna odvisnost `cross-spawn@7.0.6` je samostojno
povzročila izhod 1, `minimatch@10.2.6` samo z MEDIUM pa izhod 0.
Pri ponovitvi izberi različice glede na trenutno bazo.

## Popravki npm odvisnosti 19. 12. 2026

Primerjava z isto bazo Trivy (19. 12. 2026 ob 13.11 UTC) šteje vsako
pojavitev CVE v posamezni zaklepni datoteki. Število različnih CVE je
padlo s sedem na dva.

| Paket | Prej CRITICAL / HIGH / MEDIUM | Potem CRITICAL / HIGH / MEDIUM |
| --- | --- | --- |
| frontend | 2 / 2 / 2 | 0 / 0 / 2 |
| backend | 2 / 3 / 2 | 0 / 0 / 2 |
| e2e | 0 / 0 / 0 | 0 / 0 / 0 |
| mcp-server | 0 / 0 / 0 | 0 / 0 / 0 |

- Vite 8.3.6 → 8.3.8 v obeh paketih odpravlja
  [CVE-2026-140097](https://github.com/advisories/GHSA-p4f5-76q4-ffq7).
  Frontend ima neposredno razvojno odvisnost, backend jo uporablja
  prek Vitesta. Vite zahteva vsaj Node.js 22.12 v seriji 22.
- `cross-spawn` 7.0.6 → 7.1.2 v obeh paketih pokriva
  [CVE-2026-137199](https://github.com/advisories/GHSA-ghv9-86vm-4v8m),
  [CVE-2026-137198](https://github.com/advisories/GHSA-m6qr-m48x-3xhh) in
  [CVE-2026-137197](https://github.com/advisories/GHSA-w3gc-668g-rf8f).
  ESLint ter na backendu tudi cross-env in foreground-child dovoljujejo
  to različico v razponu `^7.0.6`.
- Na backendu `@prisma/config@7.10.1` zahteva točno `effect@3.20.0`.
  Za [CVE-2026-121707](https://github.com/advisories/GHSA-7589-6fvf-x4pw)
  je začasna izjema npm `overrides` omejena na tega starša in različico.
  Preverjeno z `effect@3.22.1`, migracijami in backend testi.
  Ob nadgradnji Prisma preveri `npm explain effect --prefix backend`,
  odstrani izjemo, ko jo nadomesti varna različica iz paketa Prisma,
  ter ponovi čisto namestitev, teste in pregled.
- `minimatch@10.2.6` ostaja v obeh paketih. Za
  [CVE-2026-118764](https://github.com/advisories/GHSA-g3hv-75wg-m249) in
  [CVE-2026-140006](https://github.com/advisories/GHSA-c859-jr93-m5j4)
  je skupni popravek 11.0.8. Trenutni ESLint, @eslint/config-array,
  @typescript-eslint/typescript-estree in na backendu readdir-glob
  zahtevajo 10.x. Počakaj na popravek za 10.x ali usklajeno nadgradi
  starše po preverjanju združljivosti. Pri tem preveri tudi izvoz ZIP.
  Izogibaj se globalnemu vsiljevanju različice 11.

Preverjeno z Node.js 22.24.0 in npm 11.19.0. Za ponovitev uporabi
`npm ci` v frontend, backend in e2e ter oba zgornja zagona MegaLinterja.
Sedem prekoračitev kompleksnosti in prazen catch ostajajo ločene
ugotovitve celotnega pregleda.
