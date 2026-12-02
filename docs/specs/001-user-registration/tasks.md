# 001 – Naloge za registracijo prek povabil

Izhodišče sta [potrjena specifikacija](spec.md) in [tehnični načrt](plan.md). Oznake SK1–SK7 se nanašajo na oštevilčene [sprejemne kriterije v 5. razdelku specifikacije](spec.md#5-sprejemni-kriteriji). Povezava naloge s kriterijem pomeni, da prispeva k njegovi izpolnitvi. Končno preverjanje vseh kriterijev je v T18.

**[ODOBRITEV]** označuje zahtevano predhodno odobritev navedenega posega ali dostopa. Potrditev načrta sama ne dovoljuje sprememb zaščitenih datotek ali varnostnih nastavitev. Migracijo je v tem seznamu dovoljeno izvajati le nad potrjeno namensko lokalno testno bazo. Produkcijski podatki, produkcijske migracije, seed in spremembe CI/CD so zunaj obsega.

## 1. Priprava varnega lokalnega testnega okolja

- [ ] **T01 – Pripravi izolirano kopijo in potrdi testno bazo. [ODOBRITEV za dostop do testnega okolja in potrebne lokalne storitve]**
  - Datoteke — za referenco `backend/vitest.config.ts` in `backend/prisma.config.ts`. Sintetična konfiguracija obstaja samo v odobreni testni kopiji.
  - Odvisnosti — brez.
  - Dokončano, ko je potrjen namenski PostgreSQL 17 na loopbacku z ločeno bazo, omejeno testno vlogo, svežo testno skrivnostjo in začasno mapo za sintetične datoteke. Pred ukazi se preverijo gostitelj, vrata, baza in vloga brez izpisa skrivnosti. Izvorne občutljive datoteke in dejanski računi se ne kopirajo ali odpirajo. Če cilja ni mogoče potrditi, se ukazi, ki dostopajo do baze ali samodejno nalagajo izvorni `.env`, ustavijo.
  - Kriteriji — SK1–SK7.
  - Skill — `write-tests` za preverjanje testnega okolja pred zagonom.

## 2. Podatkovni model in Prisma migracija

- [ ] **T02 – Dodaj model in novo migracijo. [ODOBRITEV za Prisma shemo in novo migracijsko datoteko]**
  - Datoteke — `backend/prisma/schema.prisma`, nova `backend/prisma/migrations/<čas>_user_invitations/migration.sql`.
  - Odvisnosti — T01.
  - Dokončano, ko model `UserInvitation` zagotavlja en zapis na uporabnika z vezanim naslovom, enolično zgoščeno vrednostjo žetona ter časi izdaje, izteka in porabe. `User.passwordHash` dopušča prazno vrednost, obstoječi `@unique` pa dopolni enolični indeks `lower(btrim(email))`. Obstoječe migracije ostanejo nedotaknjene.
  - Kriteriji — SK1, SK3, SK4, SK6, SK7.

- [ ] **T03 – Preveri migracijo in ustvari Prisma Client. [ODOBRITEV za izvedbo migracije na potrjeni lokalni testni bazi]**
  - Datoteke — nova migracija in generirani Prisma Client v testni kopiji.
  - Odvisnosti — T01, T02.
  - Dokončano, ko `prisma migrate deploy` in `prisma generate` uspeta na prazni bazi in na ločenem sintetičnem primeru nadgradnje brez dvojnikov. Sintetični starejši dvojniki so odkriti pred uvedbo indeksa, konflikt ustavi postopek brez združevanja računov, stare zgoščene vrednosti pa se ohranijo.
  - Kriteriji — SK1, SK3, SK6.
  - Skill — `write-tests` za pripravo in preverjanje testne baze.

## 3. Domenska logika povabil

- [ ] **T04 – Ustvari neaktiven račun, članstva in povabilo.**
  - Datoteke — `backend/src/userInvitations.ts`.
  - Odvisnosti — T03.
  - Dokončano, ko ena transakcija preveri vsaj eno obstoječe aktivno podjetje, ustvari račun brez gesla in privilegirane vloge, zapiše članstva ter shrani SHA-256 zgoščeno vrednost naključnega žetona. Podvojena normalizirana e-pošta ali napaka pri izbiri podjetja ne pusti delnih zapisov.
  - Kriteriji — SK1, SK3, SK5.

- [ ] **T05 – Implementiraj sprejem in ponovno izdajo povabila.**
  - Datoteke — `backend/src/userInvitations.ts`.
  - Odvisnosti — T04.
  - Dokončano, ko sprejem preveri žeton, naslov, stanje in iztek, zunaj zaklepa izračuna Argon2 in v eni transakciji porabi povabilo ter aktivira račun. Ponovna izdaja velja le za račun pred prvo aktivacijo in pod istim zaklepom zamenja žeton za novih 72 ur. Stari žeton takoj odpove, tudi ob sočasni aktivaciji. Članstva se ne spreminjajo.
  - Kriteriji — SK2, SK4, SK5, SK6, SK7.

## 4. Backend API

- [ ] **T06 – Dodaj skrbniške poti za izdajo, seznam in ponovno izdajo.**
  - Datoteke — `backend/src/routes/users.ts`, `backend/src/app.ts`.
  - Odvisnosti — T04, T05.
  - Dokončano, ko `POST /api/users/invitations`, `GET /api/users/invitations` in `POST /api/users/:userId/invitations/reissue` uporabljajo `requireAuth`, `requireRole("ADMIN")`, strogo validacijo Zod in statusne kode iz načrta. Seznam je straniščen, vključuje čakajoče račune s poteklim povabilom in ne razkriva žetonov. Izdaja in ponovna izdaja vrneta povezavo za ročno posredovanje.
  - Kriteriji — SK1, SK3, SK4, SK5, SK7.
  - Skill — `add-api-endpoint` za priklop poti, validacijo, pravice in odzive.

- [ ] **T07 – Preveri posrednike in izberi omejevalnik. [ODOBRITEV za dostop do uvedbenega okolja ali spremembo varnostnih nastavitev, če sta potrebna]**
  - Datoteke — za pregled `frontend/vercel.json`, `backend/src/app.ts` in `.github/workflows/ci-cd.yml`. Spremembe zaščitene konfiguracije zahtevajo ločeno odobritev.
  - Odvisnosti — brez. Izvesti pred implementacijo zaščite v T08.
  - Dokončano, ko sta potrjena dejanska veriga Vercel–Render in število instanc, določen je zaupanja vreden vir identitete odjemalca, preverjene pa so omejitve izbrane rešitve, pomnilnik in delovanje med instancami. Zahteve ne morejo obiti omejitve s ponarejeno glavo `X-Forwarded-For`. Manjkajoči dostop ali potrebna sprememba konfiguracije se zabeleži in razreši pred T08.
  - Kriteriji — SK2, SK4, SK6.
  - Skill — `add-api-endpoint` za umestitev zaščite v usmerjanje.

- [ ] **T08 – Dodaj javno oddajo registracije.**
  - Datoteke — `backend/src/routes/auth.ts`, `backend/src/app.ts` in po potrebi namenski modul v `backend/src/middleware/`.
  - Odvisnosti — T05, T07.
  - Dokončano, ko `POST /api/auth/register` pred Argon2 uveljavi potrjeno omejitev pogostosti, tip in velikost telesa ter strogo validacijo. Neveljavna povabila vrnejo enotno napako, polja za vlogo ali članstvo se zavrnejo, uspeh vrne `204` brez prijavne seje. Omejitev velikosti učinkuje pred splošnim parserjem.
  - Kriteriji — SK1, SK2, SK4, SK5, SK6.
  - Skill — `add-api-endpoint` za javno pot, validacijo in odzive.

## 5. Prilagoditev obstoječe prijave

- [ ] **T09 – Obravnavaj račun brez gesla.**
  - Datoteke — `backend/src/routes/auth.ts`, `backend/src/routes/auth.test.ts`.
  - Odvisnosti — T03, T08.
  - Dokončano, ko račun pred aktivacijo dobi obstoječi enotni odgovor za neuspešno prijavo in se uporabi nadomestno Argon2 preverjanje. Aktivirani račun se prijavi z novim geslom. Obstoječe preverjanje aktivnosti, JWT, osveževanje in odjava ohranijo pogodbo.
  - Kriteriji — SK1, SK6.
  - Skilla — `add-api-endpoint` za obstoječo pot in `write-tests` za regresijo prijave.

## 6. Frontend za administratorja

- [ ] **T10 – Pripravi skrbniški obrazec za izdajo.**
  - Datoteke — `frontend/src/main.tsx`, `frontend/src/Layout.tsx`, `frontend/src/pages/UserInvitationsPage.tsx`.
  - Odvisnosti — T06.
  - Dokončano, ko ima dostop samo administrator, izbor aktivnih podjetij uporablja obstoječe iskanje in straniščenje ter ohranja izbiro med stranmi. Obrazec zahteva najmanj eno podjetje in pravilno prikaže validacijo ter konflikt e-pošte.
  - Kriteriji — SK1, SK3, SK4, SK5.

- [ ] **T11 – Prikaži čakajoča povabila in omogoči kopiranje povezave.**
  - Datoteke — `frontend/src/pages/UserInvitationsPage.tsx`.
  - Odvisnosti — T06, T10.
  - Dokončano, ko administrator vidi čakalni seznam z izteki in lahko izda novo povezavo. Svežo povezavo lahko kopira ali ročno označi. Povezava se sestavi iz izvora frontenda in relativne poti API ter ostane samo v pomnilniku. Dostava je ročna.
  - Kriteriji — SK1, SK7.

## 7. Registracijska stran

- [ ] **T12 – Dodaj javno stran za sprejem povabila.**
  - Datoteke — `frontend/src/main.tsx`, `frontend/src/pages/RegisterPage.tsx`, `frontend/src/validation.ts`.
  - Odvisnosti — T08, T09.
  - Dokončano, ko prejemnik brez prijave odpre povezavo, stran prenese žeton iz fragmenta v pomnilnik in ga odstrani iz naslova. Dostopen slovenski obrazec preveri polja, pošlje zahtevo brez poverilnic, prikaže napake in po uspehu vodi na obstoječo prijavo. Stran ne ponuja izbire vloge ali podjetja.
  - Kriteriji — SK1, SK2, SK4, SK5.

## 8. Enotski in integracijski testi

- [ ] **T13 – Dodaj enotske teste validacije in povabil.**
  - Datoteke — `backend/src/userInvitations.test.ts`, `frontend/src/validation.test.ts` in po potrebi `frontend/src/pages/RegisterPage.test.tsx`.
  - Odvisnosti — T05, T08, T12.
  - Dokončano, ko Vitest pokrije normalizacijo, obliko žetona, natančno mejo izteka, obvezna polja, mejne dolžine in ujemanje gesel, obdelavo fragmenta in prikaz napak.
  - Kriteriji — SK2, SK3, SK4, SK6, SK7.
  - Skill — `write-tests` za enotske in robne primere.

- [ ] **T14 – Pokrij skrbniški API in prijavo z integracijskimi testi. [ODOBRITEV za zagon proti namenski testni bazi]**
  - Datoteke — `backend/src/routes/users.test.ts`, `backend/src/routes/auth.test.ts`.
  - Odvisnosti — T01, T06, T08, T09.
  - Dokončano, ko Vitest in Supertest preverita skrbniške odzive, `401` in `403`, odsotnost delnih zapisov, aktivna podjetja, starejše dvojnike, prijavo pred aktivacijo in po njej ter dejanski Argon2. Preverita tudi zavrnjene in potekle povezave, ponovno izdajo, poznejšo deaktivacijo in neveljavne ali prevelike zahteve. Čiščenje zajame le sintetične zapise testa.
  - Kriteriji — SK1, SK2, SK3, SK4, SK6, SK7.
  - Skilla — `add-api-endpoint` za pogodbo poti in `write-tests` za Supertest ter preverjanje zapisov.

- [ ] **T15 – Preveri sočasnost in izolacijo podatkov. [ODOBRITEV za zagon proti namenski testni bazi]**
  - Datoteke — `backend/src/routes/users.test.ts`, `backend/src/routes/auth.test.ts` in po potrebi `backend/src/routes/access.test.ts`.
  - Odvisnosti — T05, T06, T08, T14.
  - Dokončano, ko nadzorovani testi pokrijejo dve aktivaciji, oba vrstna reda aktivacije in ponovne izdaje, dve ponovni izdaji in sočasno ustvarjanje z istim naslovom. Preverijo končno stanje, nespremenjena članstva, zavrnitev podtaknjenih privilegijev ter nedostopnost tujih računov, dokumentov in nalaganja za tuje podjetje.
  - Kriteriji — SK3, SK4, SK5, SK6, SK7.
  - Skill — `write-tests` za deterministične integracijske in avtorizacijske primere.

## 9. Preverjanje varnosti in sprejemnih kriterijev

- [ ] **T16 – Preveri zaščito povezav in registracijskega API-ja. [ODOBRITEV za dostop do testnega uvedbenega okolja, če je potreben]**
  - Datoteke — za pregled `backend/src/app.ts`, `backend/src/routes/auth.ts`, `backend/src/routes/users.ts`, `frontend/src/pages/RegisterPage.tsx` in `frontend/src/pages/UserInvitationsPage.tsx`.
  - Odvisnosti — T07, T08, T11, T12, T14.
  - Dokončano, ko preverjanje potrdi `429` pred zgoščevanjem, `no-store` pri občutljivih odzivih, varen HTTPS tok, odsotnost skrivnosti v dnevnikih in telemetriji ter pravilno delovanje prek potrjenih posrednikov. Preverita se tudi politika napotitelja in odsotnost zunanjih skript na registracijski strani.
  - Kriteriji — SK2, SK4, SK5, SK6.
  - Skilla — `add-api-endpoint` za pregled poti in `write-tests` za preverljive regresije.

- [ ] **T17 – Preveri skrbniški in uporabniški tok v brskalniku. [ODOBRITEV za uporabo potrjenega testnega okolja]**
  - Datoteke — za pregled `frontend/src/pages/UserInvitationsPage.tsx`, `frontend/src/pages/RegisterPage.tsx` in `frontend/src/pages/LoginPage.tsx`.
  - Odvisnosti — T01, T09, T11, T12.
  - Dokončano, ko je s sintetičnimi podatki preverjen celoten tok od izbire podjetij in ročnega posredovanja povezave do aktivacije in prijave. Preveri še kopiranje, uporabo s tipkovnico, napake obrazca in iztek povezave.
  - Kriteriji — SK1, SK2, SK4, SK5, SK7.

- [ ] **T18 – Potrdi vseh sedem sprejemnih kriterijev.**
  - Datoteke — referenčno `docs/specs/001-user-registration/spec.md` in testi iz T13–T15.
  - Odvisnosti — T13–T17.
  - Dokončano, ko ima vsak SK1–SK7 sled do uspešnega ciljnega avtomatiziranega ali ročnega preverjanja in so ugotovljena odstopanja odpravljena. Celovit ponovni zagon sledi v T19.
  - Kriteriji — SK1–SK7.
  - Skill — `write-tests` za pregled dokazov in pokritosti vedenja.

## 10. Lint, testi, coverage, build in končni pregled

- [ ] **T19 – Izvedi ciljna in celovita preverjanja. [ODOBRITEV za backend preverjanja proti namenski testni bazi]**
  - Datoteke — za referenco `backend/package.json`, `frontend/package.json`, `backend/vitest.config.ts` in `.github/workflows/ci-cd.yml`.
  - Odvisnosti — T01, T03, T09, T13–T15, T18.
  - Dokončano, ko v obeh paketih uspejo ciljni testi, `npm run lint`, `npm test`, `npm run test:coverage` in `npm run build`, v backendu še `npm run format:check`. Preglej pokritost novih vej in preveri združljivost z Node.js 22, PostgreSQL 17 in obstoječimi koraki CI v dovoljenem okolju.
  - Kriteriji — SK1–SK7.
  - Skill — `write-tests` za vrstni red preverjanj in pregled pokritosti.

- [ ] **T20 – Preglej končni diff in rezultate.**
  - Datoteke — vse datoteke, spremenjene pri implementaciji.
  - Odvisnosti — T16–T19.
  - Dokončano, ko diff vsebuje le odobrene spremembe, prejšnje migracije in cevovod so nedotaknjeni, v spremembah pa ni testne konfiguracije, skrivnosti ali generiranih artefaktov. Povzetek navede rezultate in morebitne blokade.
  - Kriteriji — SK1–SK7.
