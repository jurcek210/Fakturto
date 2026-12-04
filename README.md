# Fakturko

**Fakturko** je spletna platforma za zbiranje in obdelavo prejetih računov med računovodskim servisom in njegovimi strankami.

Stranke (mala podjetja in samostojni podjetniki) račune dobaviteljev naložijo v aplikacijo kot PDF ali fotografijo. Sistem iz računa samodejno prebere podatke za plačilo (najprej iz UPN QR kode, sicer z modelom umetne inteligence), računovodja jih pregleda ob izvirniku in potrdi, nato račun plača v spletni banki in ga označi kot plačan. Stranka ves čas vidi status svojih računov, vsi računi pa ostanejo urejeno arhivirani po strankah, letih in mesecih.

Rešitev ne nadomešča programa za knjiženje – pokriva korak **pred knjiženjem**: zbiranje, branje, odobritev, plačilo in hrambo računov.

## Uporabljene tehnologije

| Področje | Tehnologije |
|---|---|
| Frontend | React, TypeScript, Vite, React Router |
| Backend | Node.js, Express, TypeScript, Zod, Multer |
| Podatkovna baza | PostgreSQL, Prisma ORM, Prisma Migrate |
| Avtentikacija | JWT, osvežitveni žetoni v piškotkih `httpOnly`, Express middleware |
| Shramba datotek | MinIO (S3 združljiva objektna shramba) |
| Branje računov | zxing (UPN QR), pdf.js, zunanji model AI (npr. Claude API) |
| Opravila v ozadju | pg-boss |
| Lokalni razvoj | Docker, Docker Compose, Git, GitHub |

## Struktura repozitorija

```
├── README.md
├── .gitignore
├── frontend/        # odjemalska aplikacija (React)
├── backend/         # zaledje – REST API in worker (Express)
│   └── prisma/      # Prisma shema, migracije in seed skripta
├── docker-compose.yml
└── docs/            # projektna dokumentacija
    ├── wireframes/  # žični okvirji (PNG)
    └── adr/         # arhitekturne odločitve (MADR)
```

## Lokalni zagon

### Predpogoji

- [Git](https://git-scm.com/)
- [Docker Desktop](https://www.docker.com/products/docker-desktop/) (vključuje Docker Compose)
- [Node.js](https://nodejs.org/) 24 ali novejši

### Koraki

1. **Kloniraj repozitorij**

   ```bash
   git clone https://github.com/stanojab/Fakturto.git
   cd Fakturto
   ```

2. **Nastavi okoljske spremenljivke** – kopiraj predlogo in v `.env` nastavi svoje geslo
   (isto geslo v `POSTGRES_PASSWORD` in v `DATABASE_URL`) ter dolg naključen `JWT_SECRET`
   (ukaz za generiranje je v `.env.example`):

   ```bash
   cp .env.example .env
   ```

3. **Zaženi podatkovno bazo** (PostgreSQL v Dockerju):

   ```bash
   docker compose up -d
   docker compose ps   # fakturko-postgres mora imeti status "healthy"
   ```

4. **Namesti odvisnosti backenda in pripravi bazo:**

   ```bash
   cd backend
   npm install
   npx prisma migrate deploy   # ustvari tabele
   npx prisma generate         # generira Prisma client
   ```

5. **Napolni bazo s testnimi podatki** (≈15.000 izmišljenih zapisov, Faker):

   ```bash
   npm run db:seed
   ```

   Seed se izvede samo na prazni bazi. Za ponoven začetek (**izbriše vse podatke**):
   `npx prisma migrate reset`.

   Testni uporabniki so `admin@fakturko.test`, `racunovodja@fakturko.test` in `stranka@fakturko.test`.
   Privzeto sintetično geslo za lokalne podatke določa [seed skripta](backend/prisma/seed.ts).
   Na obstoječi lokalni bazi ukaz testnim uporabnikom nastavi to geslo brez dodajanja novih podatkov.

6. **Zaženi backend:**

   ```bash
   npm run dev
   ```

   Preveri na http://localhost:3000/health → `{"status":"ok"}`.

   Naložene datoteke računov se v MVP shranjujejo v mapo `backend/uploads/` (izključena iz Gita,
   glej [ADR 0006](docs/adr/0006-lokalni-disk-za-mvp.md)); mapo lahko spremeniš s `UPLOAD_DIR` v `.env`.

7. **Zaženi frontend** (v novem terminalu, backend mora teči):

   ```bash
   cd frontend
   npm install
   npm run dev
   ```

   Odpri http://localhost:5173 → **prijava** s testnim uporabnikom (glej korak 5). Administrator
   vidi zaslon **Stranke** (pregled, iskanje, dodajanje, urejanje, deaktivacija).
   Zahteve na `/api/...` Vite preusmeri na backend (`http://localhost:3000`).

### Uporabni ukazi (v mapi `backend/`)

| Ukaz | Opis |
|---|---|
| `npm run dev` | Zagon backenda z avtomatskim ponovnim zagonom ob spremembah |
| `npm run build` / `npm start` | Prevajanje v `dist/` in zagon prevedene različice |
| `npm run lint` | Preverjanje kode z ESLint |
| `npm run format` | Oblikovanje kode s Prettier |
| `npm run db:seed` | Polnjenje prazne baze s testnimi podatki |
| `npm test` | Zagon avtomatskih testov (potrebuje zagnano bazo) |
| `npx prisma studio` | Pregled podatkov v brskalniku |

## Registracija prek povabila

1. Prijavi se kot administrator in odpri **Povabila**. Vnesi ime, priimek in e-pošto prejemnika ter izberi vsaj eno aktivno podjetje.
2. Ustvari povabilo, kopiraj registracijsko povezavo in jo zasebno posreduj prejemniku. Povezava velja 72 ur.
3. Prejemnik odpre povezavo, vnese e-pošto iz povabila in nastavi geslo z najmanj 10 znaki. Po aktivaciji se prijavi na običajni prijavni strani. Dostop ima do podjetij, izbranih ob izdaji.
4. Če povezava poteče ali se izgubi, v seznamu čakajočih povabil izberi ponovno izdajo in posreduj novo povezavo. Prejšnja povezava takoj preneha veljati.

Za registracijo morata biti uporabljeni migraciji za povabila in skupno kvoto PostgreSQL. Če prva zazna podvojene normalizirane naslove, je pred nadaljevanjem potrebna uskladitev podatkov in obravnava neuspele migracije v Prisma Migrate. Ob izčrpani kvoti lahko registracijo ponoviš po času, navedenem v glavi `Retry-After`. [Specifikacija registracije](docs/specs/001-user-registration/spec.md)

## Izvoz arhiva stranke (US-16)

1. Prijavi se kot aktiven računovodja in v navigaciji odpri **Izvoz arhiva** (`/invoice-archive`). Izbereš lahko eno aktivno stranko, ki ti je dodeljena.
2. Vnesi začetni in končni datum ter klikni **Prenesi ZIP**. Obdobje temelji na datumu izdaje, vključuje oba mejna dneva in je lahko enodnevno. Izvoz zajame vse statuse. Računi brez datuma izdaje so izločeni.
3. Razširi preneseni ZIP. Izvirniki PDF, JPEG in PNG so v mapah `leto/mesec` po datumu izdaje. Imena sledijo vzorcu `<datum izdaje>_<izdajatelj>_<številka računa>.<končnica>`. Pri koliziji imajo razlikovalno pripono. Dokazila o plačilu so izločena.

### CSV in Excel

`racuni.csv` je v korenu ZIP-a in vsebuje po eno vrstico na račun. Stolpci so izdajatelj, številka računa, datum izdaje, rok plačila, znesek, IBAN, sklic, status in datum plačila. Zapis uporablja UTF-8 z BOM, podpičje, decimalno vejico in datume `YYYY-MM-DD`.

V Excelu 365 izberi **Podatki → Iz besedila/CSV**, odpri `racuni.csv` ter izberi UTF-8 in podpičje. V Power Queryju izklopi samodejno zaznavanje vrst ali odstrani korak samodejne pretvorbe. Pred nalaganjem nastavi **številko računa**, **IBAN** in **sklic** na **Besedilo**, da ohraniš vodilne ničle in dolge identifikatorje. Excel lahko pri neposrednem odprtju spremeni prikaz vrednosti ali jih pretvori v datume oziroma števila. Pri potencialno nevarnih besedilnih vrednostih CSV doda začetni tabulator za zaščito pred formulami. Pri namenskem uvozu ga odstrani šele po uvozu polja kot besedila in po dogovorjenem pravilu za zaščitno predpono. Excel jo lahko pri ponovnem shranjevanju spremeni. [Tehnični načrt CSV-ja](docs/specs/002-invoice-archive-export/plan.md#6-csv-in-excel)

### Tisk posameznega izvirnika

V **Mojih računih**, **Za plačilo** ali **Pregledu računa** odpri povezavo za ogled in tisk izvirnika. Za ogled in tisk veljajo obstoječa dovoljenja za dokument. Za PDF izberi **Odpri za tiskanje** in uporabi ikono tiskalnika v brskalnikovem pregledovalniku. Za JPEG in PNG po nalaganju slike klikni **Natisni**. Če brskalnik PDF shrani na disk, ga odpri v pregledovalniku in natisni od tam.

### Omejitve in napake

Trenutne meje enega izvoza so 1000 računov, 4000 izvirnikov, 100 MiB skupne vsebine izvirnikov, 4 MiB CSV-ja in 108 MiB ZIP-a. Na proces je dovoljen en aktiven izvoz na računovodjo in največ dva skupaj. Rok priprave je 90 sekund, rok pošiljanja pa 120 sekund. Meje so uveljavljene v aplikaciji. Meritve prek Vercela in Renderja še niso potrjene.

| Izid | Ravnanje |
| --- | --- |
| V obdobju ni računov | Aplikacija prikaže sporočilo in prenosa ne sproži. |
| Presežena meja ali rok priprave | Izberi krajše obdobje in poskusi znova. |
| Stranka ni več na voljo | Osveži seznam in preveri dodelitev ali aktivnost stranke. |
| Izvoz že poteka ali je storitev zasedena | Počakaj na zaključek oziroma poskusi pozneje. |
| Izvirnik manjka ali je neberljiv | Preveri shrambo izvirnikov. Priprava se ustavi z napako. |
| Prenos prekineš ali je ZIP nepopoln | Aplikacija arhiva ne shrani. Izvoz lahko ponoviš. |

### Lokalni preizkus in rezultati

- Za US-16 uporabi namenski PostgreSQL 17 na `127.0.0.1:55432` z bazo `fakturto_registration_t01` in ločeno začasno shrambo dokumentov. Pred zagonom prek povezave iz procesa Node.js potrdi bazo, namensko vlogo in različico PostgreSQL. Uporabi sintetično testno stranko, njenega računovodjo in testne dokumente. Povezovalni niz, testni JWT in `UPLOAD_DIR` podaj procesu prek njegovih okoljskih spremenljivk.
- Za lokalni UI zaženi `npm.cmd run build` in `npm.cmd start` v `backend/` na vratih 3000. V drugem terminalu iz `frontend/` zaženi `npm.cmd run dev -- --host localhost --port 5173 --strictPort` ter odpri `http://localhost:5173/login`. Uporabi isto ločeno shrambo, v kateri so izvirniki testne stranke. Za integracijske teste uporabi varovan zagon z ločeno Vitest konfiguracijo, ki ne nalaga korenskega `.env`, ter svežo začasno shrambo.
- **Potrjeno avtomatizirano.** Backend 171/171, vključno z 12 integracijskimi testi izvoza, in frontend 55/55. Pokritost vrstic je 91,92 % za backend in 90,23 % za frontend.
- **Potrjeno ročno lokalno.** Prijava računovodje, dostop do izvoza, izbira stranke in obdobja, prenos ZIP-a, struktura in vsebina ZIP-a ter vsebina CSV-ja. Delovali so tudi ogled in tisk preizkušenega računa, prazno obdobje in obravnava manjkajočih izvirnikov.
- **Odprto.** Celoten preizkus uvoza in zaščite pred formulami v ciljnem Excelu, tisk vseh dogovorjenih formatov v Chrome in Edge ter meritve na pooblaščeni namestitvi Vercel–Render. [Evidenca nalog in preverjanj](docs/specs/002-invoice-archive-export/tasks.md)

## Dokumentacija

- [01 – Zasnova rešitve](docs/01-zasnova-resitve.md)
- [02 – Funkcionalnosti in obseg](docs/02-funkcionalnosti-in-obseg.md)
- [03 – Podatkovni model](docs/03-podatkovni-model.md)
- [04 – Arhitektura in tehnološki sklad](docs/04-arhitektura-in-tehnoloski-sklad.md)
- [05 – Uporabniške zgodbe](docs/05-uporabniske-zgodbe.md)
- [06 – Wireframes](docs/06-wireframes.md)

### Arhitekturne odločitve (ADR)

Odločitve so zapisane po predlogi [MADR](https://adr.github.io/madr/) ([predloga](docs/adr/adr-template.md)).

| ADR | Odločitev | Status |
|---|---|---|
| [0001](docs/adr/0001-postgresql-kot-podatkovna-baza.md) | PostgreSQL kot podatkovna baza | sprejeto |
| [0002](docs/adr/0002-datoteke-v-objektni-shrambi.md) | Datoteke računov v objektni shrambi (MinIO), ne v bazi | sprejeto |
| [0003](docs/adr/0003-branje-podatkov-kot-opravilo-v-ozadju.md) | Branje podatkov kot opravilo v ozadju (pg-boss) | sprejeto |
| [0004](docs/adr/0004-najprej-upn-qr-nato-ai.md) | Najprej UPN QR koda, nato model AI | sprejeto |
| [0005](docs/adr/0005-docker-compose-za-lokalni-zagon.md) | Docker Compose za lokalni zagon | sprejeto |
| [0006](docs/adr/0006-lokalni-disk-za-mvp.md) | Datoteke računov v MVP na lokalnem disku namesto v MinIO | sprejeto |

## Razvojni proces

Repozitorij uporablja strategijo [GitHub Flow](https://docs.github.com/en/get-started/using-github/github-flow):

1. Iz veje `main` ustvarimo novo vejo z opisnim imenom (npr. `feature/nalaganje-racunov`, `docs/adr`).
2. Na veji delamo in redno potrjujemo spremembe (commit) ter jih potisnemo na GitHub.
3. Odpremo pull request v `main`.
4. Po pregledu pull request združimo v `main`; veja `main` je vedno v delujočem stanju.

Veja `main` je zaščitena: neposredni push, prisilno prepisovanje zgodovine in brisanje niso dovoljeni, spremembe se združujejo izključno prek pull requestov.

## Agentno programiranje

Pri razvoju registracije prek povabil smo uporabili **OpenAI Codex CLI**, terminalskega programerskega agenta za pregled repozitorija, urejanje kode in izvajanje preverjanj. Projektna navodila določajo dovoljene posege in korake, ki zahtevajo človeško odobritev. [Dokumentacija Codex CLI](https://developers.openai.com/codex/cli)

### Namestitev in zagon na Windows

1. Z nameščenim Node.js in npm v PowerShellu izvedi `npm.cmd install -g @openai/codex` in nato `codex.cmd --version`.
2. Odpri koren repozitorija Fakturto. Za lokalni ESLint in teste pred zagonom agenta namesti odvisnosti z `npm.cmd ci` v mapah `backend` in `frontend`.
3. Če potrebuješ GitHub MCP, v isti terminalski seji nastavi žeton po spodnjem postopku. Iz korena repozitorija zaženi `codex.cmd` in ob prvem zagonu sledi navodilom za prijavo.
4. Preglej projektno konfiguracijo in skript za lint, nato potrdi zaupanje projektu. V meniju `/hooks` po pregledu potrdi projektni hook. Z `/mcp` lahko preveriš, ali je strežnik GitHub na voljo. [Codex MCP](https://developers.openai.com/codex/mcp) · [Codex hooks](https://developers.openai.com/codex/hooks)

### GitHub MCP

Za dostop uporabi GitHubov osebni dostopni žeton z najmanjšimi potrebnimi pravicami za branje tega repozitorija. V PowerShellu 7.2 ali novejšem žeton vnesi prek prikritega poziva. Spremenljivka je na voljo trenutnemu terminalu in njegovim podprocesom.

```powershell
$env:GITHUB_PERSONAL_ACCESS_TOKEN = Read-Host -MaskInput 'GitHub PAT'
codex.cmd
# Ko končaš sejo Codexa:
Remove-Item Env:GITHUB_PERSONAL_ACCESS_TOKEN
```

Vrednost žetona hrani zunaj repozitorija. Izogni se zapisu v `.env` ali `.codex/config.toml`, lepljenju v pozive agentu in izpisu v diagnostične dnevnike. Projektna konfiguracija vsebuje samo ime spremenljivke in nastavi GitHub MCP na način samo za branje.

### Projektna navodila in varovala

| Datoteka ali mapa | Vloga |
|---|---|
| [`AGENTS.md`](AGENTS.md) | Namen in struktura projekta, razvojni ukazi, konvencije, testi, zaščitene datoteke in postopki odobritve. |
| [`.agents/skills/`](.agents/skills/) | `add-api-endpoint` vodi načrtovanje, validacijo in avtorizacijo Express poti. `write-tests` vodi enotske in integracijske teste v namenskem okolju ter preverjanje pokritosti. |
| [`.codex/config.toml`](.codex/config.toml) | Profil dovoljenj za Windows, ročne odobritve, omejitev zapisov na delovno območje, izklop omrežja za sandboxirane ukaze in GitHub MCP. |
| [`.codex/rules/`](.codex/rules/) | Prepovedi za ujemajoče se predpone ukazov, med drugim `git push`, `git reset --hard`, `prisma migrate reset` in `docker compose down`. |
| [`.codex/hooks.json`](.codex/hooks.json) in [skript za lint](.codex/hooks/lint-changed-files.mjs) | `PostToolUse` po urejanju z `apply_patch`, `Edit` ali `Write` zažene lokalni ESLint nad spremenjenimi datotekami TypeScript v obeh mapah `src/`. Celovita preverjanja se zaženejo posebej. |
| [`docs/specs/`](docs/specs/) | Specifikacija registracije, tehnični načrt ter naloge s sprejemnimi kriteriji in evidenco preverjanj. |

## CI/CD – neprekinjena integracija in dostava

![CI/CD Status](https://github.com/jurcek210/Fakturto/actions/workflows/ci-cd.yml/badge.svg)

### Nameščena aplikacija

Aplikacija Fakturto je nameščena v oblačnem okolju in dostopna prek naslednjih povezav:

- **Frontend (Vercel):** https://fakturto-frontend.vercel.app
- **Backend (Render):** https://fakturto-backend-latest.onrender.com
- **GitHub repozitorij:** https://github.com/jurcek210/Fakturto

### Opis CI/CD cevovoda

Za avtomatizacijo preverjanja, gradnje in nameščanja aplikacije uporabljamo GitHub Actions. Cevovod je definiran v datoteki `.github/workflows/ci-cd.yml`.

Ob ustvarjenem Pull Requestu v vejo `main` se samodejno sprožijo preverjanja kode. Po uspešni združitvi sprememb v vejo `main` se izvedeta še objava in namestitev aplikacije.

Cevovod sestavljajo naslednje faze:

1. **Lint:** Preverjanje kakovosti kode frontenda in backenda z orodjem ESLint.
2. **Build:** Gradnja React/Vite frontenda in TypeScript/Node.js backenda ter priprava artefaktov.
3. **Test:** Izvajanje avtomatskih testov z orodjem Vitest in priprava poročil o pokritosti kode.
4. **Publish Image:** Izgradnja in objava Docker slike backenda v GitHub Container Registry (GHCR).
5. **Migrate:** Samodejno izvajanje migracij PostgreSQL podatkovne baze z orodjem Prisma.
6. **Deploy Backend:** Sprožitev namestitve nove Docker slike na Render prek Deploy Hooka.
7. **Deploy Frontend:** Gradnja in objava frontenda na Vercel z uporabo Vercel CLI.

### Zaščita glavne veje

Veja `main` je zaščitena. Spremembe se vanjo vključujejo prek Pull Requestov, pri čemer morajo biti preverjanja `lint`, `build` in `test` uspešno zaključena.

S tem zagotovimo, da se pred združitvijo preveri pravilnost kode, po združitvi pa se samodejno izvede postopek dostave aplikacije.
