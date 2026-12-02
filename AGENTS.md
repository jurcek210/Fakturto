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