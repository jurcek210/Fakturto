# 001 – Tehnični načrt registracije prek povabil

## 1. Povzetek rešitve

Administrator ustvari neaktiven račun uporabnika stranke z najmanj enim članstvom in prejme povezavo za ročno posredovanje. PostgreSQL hrani stanje povabila. Prejemnik brez prijave odda podatke in geslo, zaledje pa v eni transakciji porabi povabilo in aktivira račun. Uporabnik nato uporabi obstoječo prijavo. [Potrjena specifikacija](spec.md)

## 2. Izhodišče pred implementacijo registracije

- Express priklopi usmerjevalnike za avtentikacijo, stranke in račune v `app.ts`. `auth.ts` normalizira e-pošto, preverja Argon2 in aktivnost računa ter izdaja JWT in rotacijski osvežitveni piškotek. Poti za registracijo in povabila še ni.
- `requireAuth` iz baze znova prebere uporabnika in njegovo vlogo. `requireRole` omejuje dejanja, `clientScope` in `invoiceScope` pa omejujeta dostop do zapisov. Prazna vloga `firmRole` pomeni uporabnika stranke, katerega dostop izhaja iz `ClientMembership`.
- `User.email` je enoličen, vendar obstoječa omejitev primerja shranjeno vrednost. `passwordHash` je obvezen in `isActive` privzeto drži. `RefreshToken` je namenjen sejam.
- React Router ima javno prijavo in zaščiteno postavitev z `RequireAuth`. Administratorjeva stran `ClientsPage` že uporablja straniščeno iskanje strank. `apiFetch` dodaja dostopni žeton in ob odgovoru 401 poskusi obnoviti sejo.
- Obstoječi `auth.test.ts`, `access.test.ts` in `clients.test.ts` uporabljajo Vitest in Supertest. `createWorld()` pripravi testne uporabnike, članstva, dodelitve in ločene stranke. Frontend ima vzorec enotskih testov v `validation.test.ts`.

## 3. Predlagani podatkovni model

| Sprememba | Namen |
| --- | --- |
| `UserInvitation` oziroma tabela `user_invitations` | En zapis na povabljeni račun. `userId` je enoličen tuji ključ na `User`. |
| `tokenHash` | Nullable in enolična SHA-256 zgoščena vrednost trenutnega žetona. Po porabi se izbriše. |
| `issuedAt`, `expiresAt`, `consumedAt` | Časi izdaje, izteka in porabe v UTC, pri čemer je `consumedAt` prazen do prve aktivacije. Porabljeni zapis se ohrani tudi po deaktivaciji uporabnika. |
| `email` na povabilu | Normaliziran naslov ob izdaji. Sprejem zahteva ujemanje z njim in s trenutnim naslovom vezanega uporabnika. |
| `User.passwordHash` postane nullable | Račun pred prvo aktivacijo nima gesla. Prijava za prazno vrednost uporabi obstoječo pot z nadomestno zgoščeno vrednostjo in vedno zavrne prijavo. Obstoječe zgoščene vrednosti se ohranijo. |
| Dodatni enolični izrazni indeks nad `lower(btrim(email))` | SQL migracija zaščiti pred sočasnimi dvojniki, tudi če drug zapis uporablja starejši zapis naslova. Obstoječi `@unique` se ohrani za poizvedbe Prisma. Pred migracijo preveri skupine podvojenih normaliziranih naslovov in ob konfliktu ustavi uvedbo do odobrene uskladitve. |

Za nove naslove uporabi enako normalizacijo kot prijava in preveri, da pravila aplikacije in PostgreSQL za podprto obliko e-pošte dajo enak rezultat. Preverjanje obstoječih naslovov uporabi isti SQL izraz kot indeks. Migracija se najprej preveri na prazni testni bazi in na sintetičnih starejših zapisih.

## 4. Utemeljitev shranjevanja povabil

Predlagan je namenski model v PostgreSQL. Sam podpisan žeton ne zagotovi trajne enkratne uporabe in takojšnje razveljavitve po ponovni izdaji. `isActive` sam ne razlikuje med čakanjem na prvo aktivacijo in poznejšo deaktivacijo. En zapis na uporabnika omogoča zamenjavo trenutnega žetona in ohrani dokaz o porabi. Ločena tabela ohrani stanje povabila zunaj gesla in prijavnih sej ter omogoči skupno transakcijo z uporabnikom in članstvi. [ADR-0001](../../adr/0001-postgresql-kot-podatkovna-baza.md)

## 5. Pogodba API

| Metoda in pot | Dostop in vhod | Uspeh | Pričakovane napake |
| --- | --- | --- | --- |
| `POST /api/users/invitations` | Aktivni administrator. JSON `{ fullName, email, clientIds }`, najmanj en različen UUID podjetja. | `201` in `{ userId, registrationPath, expiresAt }`. | `400` neveljaven vhod ali izbira podjetja, `401` brez veljavne prijave, `403` napačna vloga, `409` obstoječa e-pošta. |
| `GET /api/users/invitations` | Aktivni administrator. Straniščena poizvedba `page`, `pageSize` in po potrebi iskanje `search`. | `200` in `{ items, total, page, totalPages }`. Postavke vsebujejo `userId`, `fullName`, `email` in `expiresAt` za račune, ki čakajo na aktivacijo, tudi če je povabilo poteklo. | `400` neveljavna poizvedba, `401`, `403`. |
| `POST /api/users/:userId/invitations/reissue` | Aktivni administrator. UUID v poti in brez poslovnih polj v telesu. | `200` in `{ userId, registrationPath, expiresAt }`. | `401`, `403`, `404` neveljaven UUID ali neobstoječ račun, `409` račun ne čaka na prvo aktivacijo. |
| `POST /api/auth/register` | Brez prijave. JSON `{ token, fullName, email, password, passwordConfirmation }`. | `204` brez telesa, dostopnega žetona ali piškotka. | `400` napake polj ali enotna napaka za neuporabno povabilo, `413` prevelika zahteva, `415` napačen tip vsebine, `429` omejitev pogostosti. |

Napake imajo obliko `{ error, details? }`, pri validaciji so podrobnosti vezane na polja. Podvojen naslov dobi sporočilo iz US-09 samo na zaščiteni poti. Pri neuporabnem povabilu je odziv enak za neznan, potekel, porabljen ali nadomeščen žeton ter za napačen e-poštni naslov. Po izčrpanem ponavljanju transakcije uporabi začasen `503`. Nepričakovani `500` ima splošno sporočilo.

## 6. Načrt backenda

1. Pod `/api/users` priklopi nov usmerjevalnik z `requireAuth` in `requireRole("ADMIN")`. Javno oddajo dodaj v obstoječi `authRouter`. Validacijo in poslovne operacije povabil loči od HTTP obravnave.
2. Za vsak vhod uporabi strogo shemo Zod in izrecno preslikavo polj. Omeji dolžino imena, e-pošte, gesla in seznama podjetij. Geslo ima najmanj 10 znakov, se ne obrezuje in se ujema s ponovitvijo. Nepričakovana polja za vlogo, aktivnost ali članstvo javna pot zavrne.
3. Ob izdaji v transakciji preveri identifikatorje podjetij z `clientScope` administratorja ter skupaj zapiši uporabnika z `firmRole = null` in `isActive = false`, članstva in povabilo. Predlog za izbiro je omejitev na aktivna podjetja, skladno s privzetim seznamom strank. Konflikt e-pošte na ustreznem indeksu preslikaj v `409`.
4. Pri aktivaciji pred Argon2 opravi poceni preverjanje povabila. Po zgoščevanju v transakciji še enkrat preveri pogoje in zapiši le ime, geslo in aktivnost. Vlogo, e-pošto in članstva določa obstoječi zapis.
5. Prijavo prilagodi zgolj za pričakovano manjkajoče geslo. Ohrani preverjanje aktivnosti, enotno napako za napačno prijavo, JWT, osveževanje, odjavo in obstoječa pravila dostopa do računov.

## 7. Načrt frontenda

- V zaščiteno postavitev dodaj skrbniško stran `/users/invitations` in povezavo v `Layout`. Obrazec sledi vzorcu `ClientForm`, za izbiro podjetij pa uporabi obstoječi straniščeni `GET /api/clients`. Izbrane postavke ohrani pri prehodu med stranmi in pri iskanju.
- Stran prikaže čakajoče uporabnike, datum izteka in dejanje ponovne izdaje. Povezavo sestavi iz trenutnega izvora frontenda in relativne poti, ki jo vrne API. Po izdaji omogoči kopiranje ter ročni izbor povezave, če odložišče odpove. Žeton ostane le v pomnilniku prikaza.
- Javno stran `/register` dodaj zunaj `RequireAuth`. Žeton preberi iz fragmenta `#token=…`, odstrani ga iz naslovne vrstice z zamenjavo zgodovine in ga hrani v pomnilniku. Ob ponovnem nalaganju uporabnik odpre izvirno povezavo. Uporabi neposredni `fetch` brez poverilnic za registracijo, `apiFetch` pa za skrbniške poti.
- Prikaži slovenske napake ob poljih in splošno sporočilo za neuporabno povabilo. Med oddajo onemogoči ponovni klik. Po `204` ponudi prehod na `/login`. Aktivacija ne zamenja obstoječe seje v brskalniku.

## 8. Življenjski cikel povabila

Uporabi `randomBytes(32)` in zapis Base64URL. Ob izdaji shrani samo SHA-256 zgoščeno vrednost. Stranki vrni relativno pot `/register#token=…` šele po potrditvi transakcije. Povezava velja, dokler je `expiresAt` strogo večji od časa preverjanja, največ 72 ur od izdaje.

Ponovna izdaja za isti čakajoči račun zamenja zgoščeno vrednost in čase. Aktivacija primerja trenutno zgoščeno vrednost, iztek, prazni `consumedAt`, vezani naslov in stanje uporabnika. Ob uspehu nastavi `consumedAt`, počisti `tokenHash` ter shrani Argon2 geslo in aktivira račun. Odpiranje strani in neuspešna validacija ne porabita povezave. Ob izgubljenem uspešnem odgovoru izdaje lahko administrator ponovi izdajo, po izgubljenem odgovoru aktivacije pa se uporabnik lahko prijavi.

## 9. Sočasne zahteve

- Ustvarjanje računa, članstev in povabila je ena transakcija. Enolični indeks nad e-pošto odloči pri dveh sočasnih zahtevah. FK in enolična omejitev članstva preprečita delne in podvojene povezave.
- Aktivacija in ponovna izdaja zakleneta isti zapis povabila v PostgreSQL prek parametriziranega `SELECT … FOR UPDATE` v transakciji Prisma. Po pridobitvi zaklepa ponovno prebereta trenutno stanje in preverita iztek s svežim časom. Uporabita tudi pogojni zapis in preverita, da je bila spremenjena natanko ena vrstica. Sprememba uporabnika pri aktivaciji je pogojna na neaktiven račun brez gesla in z ustreznim naslovom ter prazno vlogo. Če kateri zapis odpove, transakcija razveljavi celoten poskus.
- Dve aktivaciji ne moreta uspeti. Če prva potrdi ponovno izdajo, stari žeton ob aktivaciji odpove. Če prva potrdi aktivacija, ponovna izdaja dobi `409`. Pri dveh ponovnih izdajah velja zadnja potrjena povezava. Prehodne transakcijske konflikte ponovi omejeno in vedno s ponovnim branjem. Argon2 izvedi zunaj zaklepa.

## 10. Varnostni ukrepi

- Skrbniške poti preverijo trenutno vlogo in aktivnost. Javni obrazec sprejema le podatke za nastavitev gesla. Obstoječi filtri dostopa še naprej veljajo tudi pri neposrednem dostopu do računov in datotek. [ADR-0006](../../adr/0006-lokalni-disk-za-mvp.md)
- Produkcijske povezave uporabljajo HTTPS. Fragment prepreči pošiljanje žetona v HTTP URL. API, odjemalec in morebitna telemetrija izpustijo telesa zahtevkov, žetone, povezave, gesla in zgoščene vrednosti. Občutljivi odzivi imajo `Cache-Control: no-store`. Na registracijski strani uporabi politiko brez napotitelja in brez zunanjih skript.
- Pred namenskim parserjem JSON in Argon2 uveljavi drsečo kvoto 20 zahtev v 60 sekundah. V kratki transakciji zakleni edino vrstico namenske tabele PostgreSQL in po pridobitvi zaklepa preberi čas baze. Odstrani potekle vnose ob naslednjem sprejemu in hrani največ 20 časovnih oznak. Kvoto si delijo vse instance in obe vstopni poti. Omejevalnik ne bere posredovanih HTTP glav. Vse zahteve uporabljajo isto kvoto, zato jo lahko začasno izčrpa en odjemalec. Namenski parser velikosti 4 KiB ostane pred splošnim `express.json()`.
- Pred zagonom nove različice uporabi migracijo. Sočasne zahteve preveri z dejansko lokalno bazo, izpad pa s simulirano zavrnitvijo transakcije.

## 11. Načrt testov

- Vitest v zaledju preveri normalizacijo, strogo validacijo, mejo dolžine gesla, format žetona, ujemanje e-pošte in iztek ob točni časovni meji. Frontend Vitest preveri validacijo obrazca, obdelavo fragmenta in preslikavo napak. Prek uporabniškega toka preveri izbiro podjetij, izdajo, kopiranje, napake in prehod na prijavo.
- Supertest prek `request(app)` preveri zaščito skrbniških poti (`401` in `403`), popoln zapis računa, članstev in povabila, zavrnitev praznega ali napačnega seznama podjetij in odsotnost delnih zapisov. Pokrije dvojnike, tudi pri starejših naslovih in sočasnih zahtevah, ter odsotnost skrivnosti v seznamu povabil.
- Preveri zavrnitev prijave pred aktivacijo ter uspešno prijavo po njej z dejanskim Argon2. Preveri neveljavne povezave, ponovno izdajo, ponovitev po aktivaciji, poznejšo deaktivacijo in zavrnitev podtaknjene vloge ali članstva. Preveri, da uporabnik vidi svoje račune, tujih pa ne more najti, odpreti, prenesti ali naložiti v tuje podjetje.
- V namenski bazi nadzorovano preizkusi oba vrstna reda sočasne aktivacije in ponovne izdaje, dve sočasni aktivaciji ter dve sočasni izdaji. Preveri odzive in končno stanje v bazi. Uporabi `createWorld()` ter počisti le ustvarjene testne zapise in datoteke.

## 12. Predvidene datoteke

| Področje | Nove ali spremenjene datoteke v fazi implementacije |
| --- | --- |
| Podatki | `backend/prisma/schema.prisma` ter migraciji `20261202133000_user_invitations` in `20261202180000_registration_rate_limit`. Prisma Client se generira z obstoječim ukazom. |
| Backend | `backend/src/app.ts`, `backend/src/routes/auth.ts`, nova `backend/src/routes/users.ts`, `backend/src/userInvitations.ts`, pripadajoči `userInvitations.test.ts` in `routes/users.test.ts`, dopolnjen `routes/auth.test.ts`. |
| Frontend | `frontend/src/main.tsx`, `frontend/src/Layout.tsx`, novi strani `pages/UserInvitationsPage.tsx` in `pages/RegisterPage.tsx`, validacija in testi ob kodi po vzorcu `frontend/src/validation.test.ts`. |

## 13. Uporaba projektnih skillov

- `add-api-endpoint` vodi pogodbo, izbiro usmerjevalnika, uporabo obstoječih varoval, Zod, transakcije in obliko napak. Pri implementaciji preveri stranske učinke na bazo in varovanje povezanih zapisov.
- `write-tests` vodi postavitev testov ob kodi, uporabo `createWorld()`, preverjanje uspeha in zavrnitev, čiščenje po identifikatorjih ter ciljna in celovita preverjanja v potrjenem testnem okolju.

## 14. Lokalno preverjanje in obstoječi CI/CD

1. Pripravi ločeno lokalno kopijo projekta iz dovoljenih izvornih datotek. Izključi skrite datoteke okolja, poverilnice, naložene račune in obstoječe podatke. Obstoječi Vitest neposredno naloži `../.env`, Prisma pa ga naloži, če obstaja. Zato v izvorni kopiji teh ukazov ne zaganjaj. Preverjanje se izvede v namenski kopiji, kjer uporabnik ali odobren testni postopek pripravi svež sintetični testni vhod za obstoječi nalagalnik. Izvornih občutljivih datotek se ne odpira, kopira ali spreminja.
2. Uporabi namenski PostgreSQL 17 na loopback naslovu z ločeno bazo, svežo testno vlogo brez dostopa do drugih baz ter naključno testno skrivnostjo za JWT. Pred zagonom preveri gostitelja, vrata, ime in uporabnika baze glede na pričakovane lokalne vrednosti, brez izpisa gesla ali povezovalnega niza. Uporabi sintetične zapise, začasno mapo za naložene testne datoteke in `npx prisma migrate deploy` ter `npx prisma generate` v testni kopiji. Brez potrjenega cilja se backend testni zagon ustavi. [ADR-0005](../../adr/0005-docker-compose-za-lokalni-zagon.md)
3. Najprej zaženi ciljna preverjanja z `npm test -- <pot>`. V obeh paketih nato izvedi `npm run lint`, `npm test`, `npm run test:coverage` in `npm run build`, v backendu še `npm run format:check`. Preglej pokritost novih vej in diff. Na Windows lahko uporabiš `npm.cmd`.
4. Lokalni `ci-cd.yml` že uporablja Node.js 22, PostgreSQL 17, sintetično testno konfiguracijo, `prisma generate`, `prisma migrate deploy` in coverage za oba paketa. Načrt uporablja obstoječe odvisnosti in ukaze. Vercel že preusmerja `/api` na backend in odjemalske poti na SPA. Uvedbeni vrstni red cevovoda je migracija pred Renderjem in nato Vercel. Migracijo preveri tudi s staro različico aplikacije v prehodnem oknu. Združljivost je ocenjena iz konfiguracije, dejanski zagon se preveri ob implementaciji. [CI/CD](../../../.github/workflows/ci-cd.yml)

## 15. Tveganja, odvisnosti in odločitve za potrditev

- Potrditi je treba namenski model, nullable `passwordHash` in SQL indeks nad normalizirano e-pošto. Pred uvedbo je treba z odobrenim postopkom določiti, kako obravnavati morebitne stare konflikte naslovov brez samodejnega združevanja računov. Obstoječe tipe in klice Prisma preveri tudi v seedu in stari različici aplikacije, brez zagona seeda.
- Potrditi je treba omejitev izbire na aktivna podjetja. Če se podjetje deaktivira po izdaji povabila, predlog ohrani članstvo in uporabi obstoječa pravila dostopa, vključno z omejitvijo nalaganja računov za neaktivno podjetje.
- Na uvedbenem okolju še ostajata odprti potrditvi dejanske verige posrednikov in števila instanc. Skupna kvota PostgreSQL je zasnovana tako, da od teh podatkov ni odvisna.
- Pred integracijskim zagonom je potrebna potrjena namenska lokalna baza. Sprememba sheme in migracija zahtevata izrecno odobritev pred implementacijo.

## 16. Preverjanje pred produkcijsko uvedbo

1. **Render.** V storitvi za backend na strani **Compute** zabeleži število instanc in nastavitve samodejnega skaliranja, če je vključeno. V **Events** oziroma **Deploys** preveri trenutno različico, zadnjo uspešno uvedbo in zdravje storitve. Potrdi, da vse instance uporabljajo isto PostgreSQL bazo, in preveri HTTPS na neposrednem naslovu storitve. Uporabi obstoječo pot `GET /health` za preverjanje dosegljivosti. Število instanc za to preverjanje samo zabeleži. [Render Scaling](https://render.com/docs/scaling) · [Render Deploys](https://render.com/docs/deploys)
2. **Vercel.** V produkcijskem projektu preveri aktivno uvedbo, domeno in izvorno različico. Primerjaj usmeritev `/api/:path*` iz `frontend/vercel.json` z naslovom storitve Render. V brskalniku preveri HTTPS in polje **Network**. Zahteva naj ostane na izvoru frontenda, Vercel pa jo posreduje na Render brez preusmeritve brskalnika. Dnevnik zunanjega izvora na Vercelu poveži z zapisom Render za isto pot, čas in status. Zabeleži tudi, ali je neposredni naslov Render javno dosegljiv. [Vercel Rewrites](https://vercel.com/docs/routing/rewrites) · [Render Logs](https://render.com/docs/logging)
3. **Varnost toka.** Celoten tok in `429` preveri na odobrenem predprodukcijskem okolju z namensko bazo in sintetičnimi podatki. Preveri `Retry-After`, `Cache-Control: no-store` in skupno kvoto prek obeh vstopnih poti. Preveri, da fragment izgine iz naslova, obrazec ne nalaga zunanjih skript in uporablja `no-referrer`. V dnevnikih Vercela, Renderja in povezanih odtokih oziroma telemetriji preveri, da ni registracijskih povezav, teles zahtev, gesel, žetonov, njihovih zgoščenih vrednosti ali avtorizacijskih glav. V dokazila zapiši čas, pot in status brez vsebine zahtev. [Vercel Runtime Logs](https://vercel.com/docs/logs/runtime) · [Vercel Log Drains](https://vercel.com/docs/drains/reference/logs) · [Render Logs](https://render.com/docs/logging)
4. **Baza pred migracijo.** Odgovorna oseba naj potrdi ciljno instanco, ime baze, shemo in uporabniško vlogo samo za branje. V odobrenem odjemalcu za PostgreSQL izvede spodnji pregled. Ukaz uporabi za shemo `public`, ko je potrjeno, da je cilj migracije prav ta shema. Poizvedba za dvojnike uporablja isti izraz kot migracija in vrne samo število skupin. Ob časovni prekoračitvi, dvojnikih ali nerešeni migraciji naj uvedba počaka na pregled. Uskladitev naslovov je ločena od tega preverjanja. [Prisma Migrate Resolve](https://docs.prisma.io/docs/cli/migrate/resolve)

```sql
BEGIN READ ONLY;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '20s';

SELECT current_database(), current_user, current_setting('server_version');

SELECT count(*) AS duplicate_normalized_email_groups
FROM (
  SELECT 1
  FROM public.users
  GROUP BY lower(btrim(email))
  HAVING count(*) > 1
) AS duplicate_groups;

SELECT migration_name, started_at, finished_at, rolled_back_at
FROM public._prisma_migrations
ORDER BY started_at, migration_name;

ROLLBACK;
```

Pričakovano število skupin dvojnikov je `0`. Pred prvo uvedbo registracije morata biti prejšnji migraciji zaključeni, novi migraciji pa čakajoči. Zapis z vrednostma `finished_at IS NULL` in `rolled_back_at IS NULL` zahteva pregled. Preveri razpoložljivo varnostno kopijo in načrt obnove, saj migracija za povabila zaklene tabelo uporabnikov in ustvari indeks. Preveri tudi, ali obstajajo aktivni sintetični računi z znanimi prijavnimi podatki. Ročnega produkcijskega postopka seedanja pri uvedbi registracije ne sprožaj.

Cevovod izvede migracije pred sprožitvijo namestitve na Render. Uspešen klic namestitvenega hooka potrjuje sprejem zahteve. Pred potrditvijo produkcijskega toka v Renderju preveri, da je nova različica dejansko aktivna in zdrava. Preizkus povrnitve na različico pred registracijo opravi v predprodukciji tudi z neaktivnim povabljenim računom, ki ima `password_hash = NULL`.

### Evidenca produkcijske uvedbe

Po poročilu uporabnika je bil PR #12 združen v `main`, cevovod #35 pa je uspešno izvedel vseh sedem faz. Produkcija uporablja Render Free, PostgreSQL 18.7 in Vercel. Prek Vercela po HTTPS so bili uspešno preverjeni prijava administratorja, dostop do povabil, izdaja, aktivacija, prijava novega uporabnika in zavrnitev ponovne uporabe.

Pred migracijo je bilo ugotovljenih 0 skupin podvojenih normaliziranih e-poštnih naslovov. Izdelana je bila varnostna kopija in uspešno je bil prebran seznam vsebine arhiva. Obnova ostaja za preverjanje v ločenem okolju. Odprti so tudi preverjanje dejanskega števila instanc in neposredne poti na Render, popoln pregled produkcijskih dnevnikov in telemetrije ter preverjanje privzetih gesel sintetičnih računov. Podrobna merila so zabeležena pri [T07, T16 in T20](tasks.md).
