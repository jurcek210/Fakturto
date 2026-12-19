# Fakturto E2E

Playwright v brezglavem Chromiumu preverja dejanski frontend Vite, zaledje
Express, PostgreSQL 17 in lokalno shrambo dokumentov. Docker, ročno
zagnana aplikacija, korenski `.env` in razvojna baza niso potrebni.

## Namestitev

Uporabi posodobljen Node.js 22 ali 24 in običajen uporabniški račun.
Iz korena projekta v PowerShellu izvedi

```powershell
npm.cmd ci --prefix backend
npm.cmd ci --prefix frontend
Set-Location e2e
npm.cmd ci
npm.cmd run browser
npm.cmd test
npm.cmd run typecheck
```

Na Linuxu in macOS uporabi `npm` in `cd e2e`. Na Linuxu Chromium
potrebuje sistemske knjižnice. Paket embedded-postgres potrebuje
binarne datoteke za lokalno platformo. Pri namestitvi ohrani opcijske
odvisnosti. Prvi test generira Prisma Client za preverjanje tipov.

## Scenariji

Privzeti `npm test` zažene vseh pet scenarijev. Vsakega lahko v mapi
`e2e/` izbereš tudi z oznako v naslovu.

| Ukaz | Kaj preverja |
| --- | --- |
| `npm test -- -g E2E-01` | Administrator ustvari podjetje in povabilo. Prejemnica v svoji seji aktivira račun, preveri podjetje in poskusi ponovno uporabiti povezavo. |
| `npm test -- -g E2E-02` | Stranka preveri zavrnitev besedilne datoteke, odda PDF, preveri IN_REVIEW, prenese enak dokument in osveži seznam. |
| `npm test -- -g E2E-03` | Stranka odda račun. Računovodja popravi ničelni znesek in potrdi prehod iz čakalne vrste na seznam za plačilo. |
| `npm test -- -g E2E-04` | Računovodja preveri zavrnitev prihodnjega datuma in evidentira plačilo s PDF potrdilom. Stranka preveri datum tudi po osvežitvi. |
| `npm test -- -g E2E-05` | Računovodja preizkusi datumsko validacijo in prenese ZIP. Test primerja vse poti, bajte izvirnikov in celoten CSV ter preveri preusmeritev stranke in administratorja. |

## Izolacija in podatki

`tests/support.ts` za vsak test ustvari ločen proces `run.ts`. Ta zažene
svoj PostgreSQL na prostih vratih na 127.0.0.1 in ustvari bazo
`fakturto_e2e`. Konfiguracija `prisma.config.ts` uporabi obstoječe
migracije. Vsak test dobi svoj začasni imenik za podatke, datoteke in
predpomnilnik Vite. Privzeto se testi izvajajo zaporedno, saj generirajo
Prisma Client v isti mapi backenda. Hkratnih zagonov v istem delovnem
drevesu ne uporabljaj.

`fixtures.ts` pripravi administratorja, računovodjo, stranko in podjetji
A ter B. Računovodja in stranka sta povezana le s podjetjem A.
Prvi trije scenariji začnejo brez računov. Četrti dobi račun
READY_FOR_PAYMENT. Peti dobi računa na obeh mejah januarja 2026,
po enega dan pred obdobjem in po njem ter račun podjetja B sredi obdobja.
`pdf.ts` ustvari ponovljive dokumente brez časovnih metapodatkov.

Pred začetkom testa zaganjalnik preveri `/health` in `/login`.
Geslo za ta zagon in lokalni naslov posreduje prek povezave med
procesoma. Dodatne seje uporabljajo ločene brskalniške kontekste.
Preverjanja uporabljajo vmesnik, odzive na dejanja v brskalniku
in prenesene datoteke. Po testu se strežnika in baza ustavijo,
začasni imenik se odstrani. Ob prisilni prekinitvi procesa lahko
ostane imenik s predpono `fakturto-e2e-` v sistemski začasni mapi.

## Poročila

`npm run report` odpre zadnje poročilo HTML iz `playwright-report/`.
Neuspeh vrne neničelno izhodno kodo. V `test-results/` se ob neuspehu
ohranijo video WebM, posnetek PNG in sled ZIP. Sled odpreš z
`npx playwright show-trace <pot-do-trace.zip>`.
Pred novim zagonom shrani rezultate, ki jih želiš obdržati.
Sledi lahko vsebujejo prijavne podatke začasne seje in povezave
do povabil. Rezultati so izključeni iz Gita.

## GitHub Actions

Workflow [CI/CD Pipeline](../.github/workflows/ci-cd.yml) za vsak PR proti
`main` zažene samostojen job `e2e` vzporedno z lintom, gradnjo in testi
Vitest. Pri pushu na `main` ga preskoči. Obstoječe odvisnosti namestitve
in produkcijskih migracij ostanejo enake.

**Obvezno preverjanje za zaščito veje main je `e2e`.** Po prvem zagonu
na GitHubu v pravilih za `main` pod *Require status checks to pass*
izberi preverjanje `e2e` iz GitHub Actions (workflow `CI/CD Pipeline`).
To je nastavitev repozitorija. Komentar ni pogoj za združitev.

Runner `ubuntu-latest` uporablja Node.js 22. V vseh treh paketih izvede
`npm ci`, v E2E z `--include=optional` za paket PostgreSQL za Linux x64.
`npm run browser -- --with-deps` namesti Chromium Headless Shell, FFmpeg
in sistemske knjižnice. Testi tečejo kot običajni uporabnik. Ne potrebujejo
produkcijskih skrivnosti ali storitve PostgreSQL iz joba `test`.
Po `npm test` sledi `npm run typecheck`, saj testni zaganjalnik generira
Prisma Client. Napaka katerega koli od obeh korakov pomeni neuspešen job.

### Artefakti in komentar

Številka poskusa GitHub Actions nadomesti `N` v imenih. Hramba je sedem dni.

| Artefakt | Vsebina | Nalaganje |
| --- | --- | --- |
| `e2e-json-N` | `test-results/results.json` s statistiko in rezultati | Po vsakem zagonu |
| `e2e-html-N` | `playwright-report/` | Po vsakem zagonu |
| `e2e-failures-N` | WebM, PNG in `trace.zip` iz `test-results/` | Ob neuspehu, če datoteke obstajajo |

Za PR iz istega repozitorija job `e2e-comment` takoj po uspehu ali
neuspehu `e2e` pokliče [E2E PR comment](../.github/workflows/e2e-comment.yml)
prek `workflow_call`. Lokalni klic uporabi različico workflowa iz istega
commita, zato lahko komentira že prvi PR, ki uvaja to datoteko.

Za PR iz forka se neposredni klic preskoči. Isti workflow takrat komentira
prek `workflow_run` po zaključku celotnega CI/CD. Ta pot zahteva, da je
workflow že na privzeti veji. Če GitHub zahteva odobritev zagona PR-ja
iz forka, se mora najprej izvesti CI. Pri pushu na `main`, preklicanem
ali preskočenem jobu `e2e` se komentar ne objavi.

Komentator uporablja samo `actions: read` in `pull-requests: write`.
Ne prevzame kode PR-ja. Iz podatkov GitHuba preveri izvorno vejo,
repozitorij in SHA odprtega PR-ja. Zastarele rezultate prezre.
Izid povzame iz joba `e2e`, števila in naslove neuspešnih testov pa
iz omejeno velikega JSON poročila. Če poročilo manjka, npr. zaradi
napake pri namestitvi, označi števila kot neznana. Povezave do poročila
in posnetkov doda, če artefakti obstajajo. Pri ponovitvi posodobi svoj
komentar z oznako `<!-- fakturto-e2e -->`.
