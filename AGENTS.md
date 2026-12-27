# AGENTS.md – Fakturto
## 1. Namen projekta

Fakturto je spletna aplikacija za zbiranje, pregled, obdelavo in evidentiranje plačil prejetih računov.

- Frontend: React, TypeScript, Vite, React Router.
- Backend: Node.js, Express, TypeScript, Zod, Multer.
- Podatkovna baza: PostgreSQL 17 in Prisma ORM.
- Avtentikacija: JWT in Argon2.
- Testiranje: Vitest in Supertest. CI/CD: GitHub Actions. Deployment: Render, Vercel in GHCR.

## 2. Struktura projekta

- `frontend/src/pages/` – strani uporabniškega vmesnika. `frontend/src/components/` – skupne React komponente.
- `frontend/src/main.tsx` – vstopna točka in usmerjanje.
- `frontend/src/auth.tsx` – avtentikacija uporabnikov.
- `backend/src/routes/` – REST API končne točke.
- `backend/src/middleware/` – avtentikacija in avtorizacija.
- `backend/src/app.ts` – konfiguracija Express aplikacije. `backend/src/server.ts` – zagon strežnika.
- `backend/src/test/` – skupni testni podatki.
- `backend/prisma/` – podatkovna shema, migracije in seed.
- `backend/src/generated/` – generirani Prisma Client.
- `docs/` – projektna dokumentacija.
- `.github/workflows/` – CI/CD cevovodi.

## 3. Projektna dokumentacija

Pred implementacijo funkcionalnosti preberi relevantno dokumentacijo:

- `README.md` – namestitev, zagon in razvojni proces.
- `docs/01*`–`docs/04*` – namen, obseg, podatkovni model in arhitektura.
- `docs/05-uporabniske-zgodbe.md` – uporabniške zgodbe in kriteriji sprejema.
- `docs/06-wireframes.md` – zasnova uporabniškega vmesnika.
- `docs/07-pregled-projekta.md` – pregled implementiranega MVP.
- `docs/wireframes/` – grafični prikazi uporabniškega vmesnika.
- `docs/adr/` – arhitekturne odločitve.

Pred spremembo arhitekture preveri relevantne ADR-je. Za trenutno shranjevanje dokumentov velja ADR 0006.
Pri novih funkcionalnostih upoštevaj dokumente v `docs/specs/`.

## 4. Namestitev in zagon

Za lokalni razvoj uporabljaj Node.js 24 ali novejši. CI/CD in backend Dockerfile uporabljata Node.js 22. Ohrani združljivost kode s CI okoljem.

V korenu projekta:
- `docker compose up -d` – zagon podatkovne baze.
- `docker compose ps` – preverjanje stanja baze.

V obeh paketih uporabi `npm ci` za namestitev in `npm run dev` za razvojni zagon.

V direktoriju `backend/`:
- `npx prisma migrate deploy` – izvedba obstoječih migracij.
- `npx prisma generate` – generiranje Prisma Clienta.
- `npm start` – zagon zgrajene aplikacije.

V direktoriju `frontend/`:
- `npm run preview` – predogled zgrajene aplikacije.

Uporabnik pripravi lokalno okolje na podlagi `.env.example`. Migracije izvajaj samo nad potrjeno lokalno razvojno ali testno bazo.

## 5. Lint, testi in gradnja

V obeh paketih izvedi:
- `npm run lint`
- `npm test`
- `npm run test:coverage`
- `npm run build`

Dodatni backend ukazi:
- `npm run format:check` – preverjanje oblikovanja kode.
- `npm run test:watch` – spremljanje testov.

Integracijske teste izvajaj samo nad namensko lokalno testno bazo. Nikoli ne uporabljaj produkcijske baze za testiranje.

Pred oddajo sprememb samostojno izvedi lint, teste in build za oba paketa.
Odpravi napake, ki jih povzročijo tvoje spremembe. Ne izključuj testov ali pravil linterja zaradi neuspešnih preverjanj. Če preverjanja ni mogoče izvesti, poročaj o razlogu.

## 6. Konvencije programiranja

- Uporabljaj TypeScript in obstoječe projektne vzorce.
- Imena komponent in modelov Prisma zapisuj v PascalCase.
- Funkcije, spremenljivke, pomožne module in polja Prisma zapisuj v camelCase. React strani naj imajo pripono Page. Testne datoteke naj imajo pripono `.test.ts` ali `.test.tsx`.
- Backend uporablja ESM in končnico `.js` pri relativnih uvozih.
- Upoštevaj obstoječo konfiguracijo ESLint in Prettier.
- Backend uporablja dvojne narekovaje, podpičja in končne vejice.
- Stolpci podatkovne baze uporabljajo snake_case. Identifikatorji v kodi naj bodo angleški. Besedilo uporabniškega vmesnika in dokumentacija naj bosta slovenska.
- Za validacijo podatkov uporabljaj obstoječe vzorce z Zod.
- Ohrani preverjanje avtentikacije, uporabniških vlog in dostopa.
- Domensko logiko loči od API usmerjevalnikov.
- Izogibaj se nepotrebnim odvisnostim in podvajanju kode.

## 7. Testiranje novih funkcionalnosti

- Uporabljaj Vitest, za backend API teste tudi Supertest.
- Teste postavi ob pripadajočo izvorno kodo.
- Pokrij uspešne, neuspešne in robne primere.
- Pri zaščitenih API-jih preveri avtentikacijo in avtorizacijo.
- Ohrani obstoječe teste in njihovo funkcionalnost.
- Pri odpravi napake dodaj regresijski test.

## 8. Varnost in zaščitene datoteke

Ne beri, izpisuj ali spreminjaj občutljivih datotek:
- `.env`, `.env.*` (izjema je predloga `.env.example`).
- Zasebni ključi, gesla, žetoni in druge poverilnice.

Brez izrecne potrditve uporabnika ne spreminjaj:
- `.github/workflows/`
- `backend/prisma/schema.prisma`
- `backend/prisma/migrations/`
- `backend/prisma/seed.ts`
- `backend/Dockerfile`
- `docker-compose.yml`
- `frontend/vercel.json`
- Konfiguracij okolja, deploymenta in varnostnih pravil.

Ne urejaj ročno generiranih datotek, `node_modules/`, `dist/`,
`coverage/`, `.git/` ali `backend/src/generated/`.

Ne izvajaj destruktivnih ukazov, kot so `rm -rf`,
`git push --force`, `git reset --hard`, `prisma migrate reset`
in `docker compose down -v`.

Ne dostopaj do produkcijskih podatkov ali dejanskih računov.
Ne izvajaj produkcijskih migracij, seeda ali deploymenta.
Ne obidi sandboxa ali nastavljenih varnostnih omejitev.

### Codex CLI na Windows

- Zaženi Codex iz korena repozitorija. Zaupaj projektni plasti in po pregledu potrdi hook v meniju `/hooks`.
- Projektni profil omeji sandboxirane ukaze na zapisovanje v workspace, izklopi omrežje in za razširitve zahteva ročno odobritev.
- Profil zavrne branje in zapis za navedene vzorce poverilnic. `.env.example` je berljiv, CI/CD, migracije in navedene konfiguracije pa so samo za branje.
- Pravila `.codex/rules/` blokirajo ujemajoče se predpone, tudi vse `git push` in `docker compose down`. Nizi v skriptah in druge oblike ukazov zahtevajo upoštevanje zgornjih navodil.
- PostToolUse lint preveri urejene `.ts` in `.tsx` v `frontend/src/` in `backend/src/` z lokalnim ESLintom brez samodejnih popravkov. Rezultate vrne agentu.
- Hook spremlja `apply_patch`, `Edit` in `Write`. Urejanje prek lupine in zunanji urejevalniki zahtevajo ročni zagon linta. Hook ne nadomesti preverjanj iz razdelka 5.
- Za druga imena poverilnic in poti produkcijske konfiguracije veljajo zgornja navodila. Zaupanje projekta ni dovoljenje za dostop do skrivnosti.

## 9. Razvojni proces

- Delaj v ločeni Git veji in ohrani spremembe uporabnika.
- Pred implementacijo preberi specifikacijo, načrt in naloge.
- Uporabi relevantne skille iz `.agents/skills/`, ko so na voljo.
- Spreminjaj samo datoteke, potrebne za trenutno nalogo.
- Ne izvajaj commita, pusha ali združevanja brez dovoljenja.
- Pred zaključkom preglej diff in izvedi preverjanja iz razdelka 5.
- Poročaj o spremembah, rezultatih preverjanj in omejitvah.

## 10. Avtomatiziran razvoj s Pullfrog

Ta razdelek dopolnjuje razdelke 5–9. Ne daje dovoljenja za spreminjanje zaščitenih datotek, commit, push ali združitev. Agent nikoli ne piše neposredno na `main` in ne sme obiti zaščite vej, preverjanj ali omejitev okolja.

- Pred začetkom potrdi tip naloge in natanko eno oznako `size:small` ali `size:large`. Uporabi GitHub Issue Type. Samo v osebnem repozitoriju brez omogočenih tipov in ob potrjeni odsotnosti tipa na issueju uporabi eno od oznak `type:bug`, `type:task`, `type:feature`. Če podatki manjkajo ali si nasprotujejo, ustavi avtomatizacijo.
- Za vsak issue uporabi svojo delovno vejo in en PR. V opis PR dodaj povezavo `Closes #<številka>`. Popravke in dokumentacijo ohrani v istem PR.
- **Majhen Bug.** Reproduciraj napako, ugotovi vzrok, dodaj regresijski test in omeji popravek na napako. Preveri, da test zazna napako pred popravkom in po njem uspe.
- **Majhen Task.** Omeji spremembo na zahtevano nalogo in preveri prizadeto vedenje.
- **Velik Bug ali Task.** Pred implementacijo zapiši načrt sprememb, tveganja in strategijo preverjanja z merili uspeha. Pri napaki ohrani zahtevo po reprodukciji in regresijskem testu.
- **Feature obeh velikosti.** Pred implementacijo pripravi `docs/specs/<številka>-<ime>/spec.md`, `plan.md` in `tasks.md` po vzoru obstoječih specifikacij. Pri majhni funkcionalnosti jedrnato opiši obseg, kriterije sprejema, korake in teste. Pri veliki dodaj odvisnosti, vpliv na arhitekturo in ADR-je, tveganja ter strategijo integracijskih in robnih preizkusov.
- Implementator izvede lastne teste in pregleda diff. Neodvisni pregled in potrditev zadnjega SHA opravi ločena vloga v drugem izvajanju. Implementator ne sme sam izdati te odobritve.
- Po začetni implementaciji sta na PR dovoljena skupaj največ dva samodejna poskusa popravljanja za CI in pregled kode. Nov commit ali ponovitev izvajanja števca ne ponastavi. Ob izčrpanju dodaj `needs-human` in ustavi samodejne popravke. Oznaka `agent:paused` ustavi avtomatizacijo tudi ob uspešnih preverjanjih.

### Pravila združevanja

- **Samodejna združitev.** Krmilnik lahko združi samo Pullfrog PR za Bug ali Task z oznako `size:small` po uspešnem CI in uspešnem neodvisnem pregledu zadnjega SHA. Če ima PR ali povezani issue oznako `needs-human` ali `sensitive`, se PR nikoli ne združi samodejno. Enako velja za spremembe občutljivih poti.
- **Ročna združitev.** Za Feature, `size:large`, občutljive spremembe in katero koli od oznak `needs-human` ali `sensitive` je obvezna človeška odobritev zadnjega SHA. Vzdrževalec mora pred združitvijo preveriti trenutno klasifikacijo in veljavnost zahtevane odobritve.
- **Obseg zaščite.** GitHub ob vključeni zahtevi za pregled lastnikov kode uveljavlja odobritev glede na poti v [CODEOWNERS](.github/CODEOWNERS). Oznaka sama te zahteve na GitHubu ne sproži. To omejitev v fakultetnem demonstracijskem projektu zavestno sprejemamo.

### Dokaz načrtovanja

Majhen Bug ali Task ne zahteva ločenega načrta. Za velik Bug ali Task pripravi `docs/agent-plans/issue-<številka>.md`. Za Feature uporabi novo mapo `docs/specs/<NNN>-<ime>/` z naslednjo prosto zaporedno številko in malimi črkami, številkami ter vezaji v imenu. Številka specifikacije je ločena od številke issueja.

V vsak zahtevani dokument dodaj samostojno vrstico `Issue: #<številka>` in vsebinsko izpolni razdelke iz [pravil načrtovanja](tools/agent-workflow/README.md#dokaz-načrtovanja). Po pridobitvi dovoljenja zabeleži načrtovalne dokumente v ločenem commitu pred vsako drugo spremembo, tudi pred testi. Ohrani jih do pregleda. Za preverljivo zaporedje ohrani linearno zgodovino PR-ja in pred pregledom ne združi načrta z implementacijo v isti commit.

Programska pravila in lokalni preizkusi so opisani v [tools/agent-workflow/README.md](tools/agent-workflow/README.md).
