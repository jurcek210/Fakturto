# 002 – Tehnični načrt izvoza arhiva stranke

## 1. Povzetek rešitve

Express izbere račune ene aktivne, dodeljene stranke, sestavi CSV in pretočno izdela ZIP v zasebni začasni datoteki. Odgovor za prenos pošlje šele po uspešnem zaključku arhiviranja. React uporabi obstoječo prijavo in dostop do dokumentov. Tiskanje poteka v brskalniku prek namenskega prikaza izvirnika. [Potrjena specifikacija](spec.md)

## 2. Izhodišče in arhitektura

- Vercel posreduje zahteve `/api/*` na Express na Renderju. API tam prek modula `storage.ts` bere originalne datoteke z lokalnega diska. Fizične poti shrambe temeljijo na času nalaganja, mape izvoza pa na datumu izdaje. [Usmerjanje Vercel](../../../frontend/vercel.json) · [ADR 0006](../../adr/0006-lokalni-disk-za-mvp.md)
- Obstoječi usmerjevalnik strank sprejme novo pot. Validacija in pretvorba poslovnih napak sta del HTTP obravnave, izbira podatkov in izdelava arhiva pa sta ločeni v namenskem modulu. Prisma shema, migracije, podatki računov in izvirne datoteke se ne spreminjajo.
- `apiFetch` doda Bearer JWT in ob `401` poskusi obnoviti sejo. Dostop do posameznega dokumenta še naprej uveljavlja obstoječi datotečni API. [Odjemalec API-ja](../../../frontend/src/auth.tsx) · [Datotečni API](../../../backend/src/routes/invoices.ts)

## 3. Pogodba API

**`GET /api/clients/:id/invoice-archive?from=YYYY-MM-DD&to=YYYY-MM-DD`** zahteva Bearer JWT računovodje. Telesa zahteve ni. `:id` je UUID. Stroga shema Zod zahteva po eno vrednost `from` in `to` ter zavrne ponovitve, neznane parametre, neveljavne koledarske datume in `from > to`. Datuma predstavljata koledarski dan brez časovnega pasu. Vrednosti se pretvorijo v UTC datum za primerjavo s PostgreSQL `DATE`, brez lokalnih pretvorb.

| Status | Odziv |
| --- | --- |
| `200` | Dokončan ZIP. `Content-Type: application/zip`, `Content-Disposition: attachment` z varnim imenom `racuni_<from>_<to>.zip` ter `Content-Length` dokončane datoteke. |
| `204` | Brez telesa. Odjemalec prikaže »V izbranem obdobju ni računov«. |
| `400` | Neveljavni parametri poizvedbe. Napake se po možnosti vežejo na polja. |
| `401` | Manjkajoča ali neveljavna prijava oziroma neaktiven uporabnik. |
| `403` | Prijavljeni uporabnik brez vloge računovodje. |
| `404` | Neveljaven UUID, neobstoječa, nedodeljena ali neaktivna stranka. Odziv je enak za vse te primere. |
| `422` | Izbor presega število računov ali skupno velikost izvirnikov. Uporabniku predlaga ožje obdobje. |
| `429` | Računovodja že ima aktiven izvoz na tej instanci. |
| `500` | Izvirnik manjka, je neberljiv ali neustrezen oziroma priprava arhiva nepričakovano odpove. |
| `503` | Začasna zasedenost instance, nedosegljiva začasna shramba ali iztečen rok priprave. |

Za JSON napake uporabi obliko `{ error, code, details? }` s stabilno oznako za preslikavo v uporabniški vmesnik. Pri manjkajočem izvirniku pojasni razlog brez poti ali identifikatorjev dokumenta. Odzivi izvozne poti uporabljajo `Cache-Control: private, no-store`. Po začetku prenosa se napaka obravnava kot prekinjen prenos.

## 4. Avtentikacija in izbor podatkov

1. Uporabi obstoječi `requireAuth`, dodaj `requireRole("ACCOUNTANT")` in identiteto pridobi prek `currentUser`. Stranko poišči z njenim ID-jem, `isActive: true` in `clientScope`. Enake pogoje uveljavi v poizvedbi za račune skupaj z `invoiceScope`. Pred pošiljanjem ZIP-a ponovno preveri aktivnost uporabnika, vlogo in dodelitev aktivne stranke, ker se dovoljenja med pripravo lahko spremenijo.
2. S Prisma pridobi račune z enakim `clientId` in pogojem `issueDate >= from` ter `issueDate <= to`. Primerjava izključi `NULL`. Uporabi stabilno urejanje `issueDate, id`, omeji poizvedbo na 1001 zapis in izberi samo polja za CSV ter poimenovanje. Pri 1001 zapisu takoj vrni `422`. Preveri načrt poizvedbe na sintetičnih podatkih, saj shema nima namenskega sestavljenega indeksa `(clientId, issueDate)`.
3. Za izbrane račune pridobi dokumente prek relacije z omejitvijo na `kind = ORIGINAL`. Trenutni tok nalaganja ustvari en izvirnik na račun. Če obstaja več izvirnikov, izvozi vse, pri čemer v CSV ostane ena vrstica na račun. Uredi jih po ID-ju, izberi ID, `storageKey`, `mimeType`, `sizeBytes` in `sha256` ter omeji tudi branje metapodatkov po paketih, da nepričakovano veliko dokumentov pri enem računu ne pomeni neomejenega pomnilnika. Zapise brez izvirnika zavrni. Podatke računa in dokumentov preberi v kratkem doslednem posnetku, na primer v transakciji `RepeatableRead`. Transakcijo zaključi pred branjem datotek.

## 5. Sestava ZIP-a in varna imena

1. Uporabi `os.tmpdir()` in namensko zasebno mapo na zahtevek, ustvarjeno z `mkdtemp`. Datoteko odpri izključno za nov zapis z omejenimi pravicami. Začasna datoteka je zunaj javnih poti in shrambe izvirnikov.
2. Dodajaj izvirnike zaporedno s tokovi iz `storage.openFile(storageKey)`. Dovoli samo MIME PDF, JPEG in PNG ter določi končnico prek fiksne preslikave. Med branjem preštej dejanske bajte in preveri velikost ter SHA-256 glede na metapodatke. Napaka toka, napačna velikost ali neskladen SHA-256 prekine pripravo.
3. Za pot uporabi `YYYY/MM` iz datuma izdaje ter ime `YYYY-MM-DD_<izdajatelj>_<številka>.<končnica>`. Besedilna dela normaliziraj v NFC, zamenjaj ločila poti, dvopičja, nadzorne in druge znake, ki niso dovoljeni v imenih Windows, ter odstrani končne pike in presledke. Za prazne dele uporabi `neznan-izdajatelj` in `brez-stevilke`. Omeji dolžino v UTF-8, pri krajšanju pa rezerviraj prostor za pripono in končnico. Končna pot mora imeti natanko dva koledarska imenika in en varen segment imena.
4. Evidentiraj uporabljene poti po normalizaciji, krajšanju in primerjavi brez razlikovanja velikosti črk. Pri koliziji dodaj pripono z ID-jem dokumenta pred končnico in ponovno preveri enoličnost. Izvirni naziv datoteke in ključ shrambe se ne uporabita kot poti v arhivu.
5. Dodaj `racuni.csv` v koren. Vnaprej priklopi obravnavo napak na vhodne tokove, Archiver in izhod. Vsak `warning`, tudi `ENOENT`, obravnavaj kot neuspeh. Po `finalize()` počakaj tudi na uspešen zaključek cevovoda in zaprtje izhodne datoteke. Preveri število uspešno zapisanih vnosov proti pričakovanemu številu izvirnikov in CSV-ju. [Archiver API](https://www.archiverjs.com/docs/archiver/)

## 6. CSV in Excel

- Uporabi BOM (`EF BB BF`), UTF-8, podpičje in prelom vrstice CRLF. Zapiši devet stolpcev v vrstnem redu specifikacije. Za besedilo podvoji notranje dvojne narekovaje in celotno polje ogradi z dvojnimi narekovaji. Prazna vrednost ostane prazna. Datumi so `YYYY-MM-DD`. Znesek zapiši iz vrednosti Prisma Decimal brez pretvorbe v JavaScript `number`, z decimalno vejico in brez ločila tisočic. Strogo oblikovan negativen znesek ostane številska vrednost. [Odpiranje datotek CSV v UTF-8](https://support.microsoft.com/en-us/excel/opening-csv-utf-8-files-correctly-in-excel)
- Številko računa, IBAN in sklic vzemi kot besedilo iz baze ter ohrani črke, presledke, ločila in vodilne ničle. CSV nima tipov stolpcev. Dvojni klik lahko v Excelu 365 odstrani vodilne ničle, zaokroži dolge številke, uporabi znanstveni zapis ali spremeni zapis v datum. Na strani izvoza dodaj kratko navodilo **Podatki → Iz besedila/CSV**, izberi UTF-8 in podpičje, izklopi samodejno zaznavanje vrst oziroma odstrani korak samodejne pretvorbe v Power Queryju, nato nastavi vse tri stolpce na **Besedilo** pred nalaganjem. Za ohranitev ničel se formule ne uporabljajo. [Microsoftova navodila za vodilne ničle](https://support.microsoft.com/en-us/excel/keeping-leading-zeros-and-large-numbers)
- Pred citiranjem preveri vsako uporabniško besedilno polje posebej. Zaznaj začetne `=`, `+`, `-` in `@`, tudi za začetnimi presledki ali nadzornimi znaki, njihove polnoširinske različice ter začetne kontrolne znake. Predlagana zaščita za ciljni Excel je ena dodatna tabulatorska predpona znotraj citiranega polja. Izvorna vsebina ostane za zaščitno predpono. Dokumentiraj izjemo od dobesedne vrednosti polja in pravilo za namenski uvoz, ki lahko po uvozu kot besedilo odstrani natanko eno zaščitno predpono, kadar preostanek ustreza pravilu zaznavanja. Preveri tudi izvirnike z začetnim tabulatorjem. Citiranje preprečuje premik med stolpci, zaščitna predpona pa se mora za vse dogovorjene začetke izkazati pri ročnem preizkusu ciljne različice. Če preizkus ne uspe, pred uvedbo potrdi drugo zaščito ali varen način obravnave takih vrednosti. Pri ponovnem shranjevanju CSV-ja lahko Excel zaščito spremeni. [OWASP CSV Injection](https://community.owasp.org/attacks/CSV_Injection)

## 7. Omejitve, prenos in čiščenje

- Začetni meji sta **1000 računov** in **100 MiB izvirnikov**, vključno z mejno vrednostjo. Velikost najprej seštej iz metapodatkov in nato omejitev uveljavi tudi na dejanskih prebranih bajtih. Za izhod upoštevaj še CSV in metapodatke ZIP. Omeji dejansko velikost začasne datoteke in količino podatkov CSV, da strošek ostane predvidljiv tudi pri dolgih poljih. Zapise dodajaj z načinom ZIP STORE, ker JPEG, PNG in večina PDF-jev že uporabljajo stiskanje in je obremenitev CPU pri tem načinu predvidljivejša.
- Začetni predlog je en aktiven izvoz na računovodjo in dva na proces, vključno s pošiljanjem. Na proces to pomeni približno 200 MiB za izvirnike v začasnih ZIP-ih, skupaj z dodatkom za CSV in ZIP. Presežek zavrni takoj, brez čakalne vrste. Predlagani rok priprave je 90 sekund, da ostane rezerva pred Vercelovo mejo 120 sekund do odziva izvora. Časovno omeji tudi pošiljanje in omejitve potrdi s počasnim odjemalcem. [Omejitve Vercela](https://vercel.com/docs/limits#proxied-request-timeout)
- **Pred odgovorom `200`** morajo biti uspešno končani vsi vhodni tokovi, zapis CSV-ja, finalizacija arhiva ter zaprtje začasne datoteke. Po ponovnem preverjanju dostopa odpri pripravljeno datoteko, pridobi njeno dejansko dolžino in šele nato pošlji ZIP glave. Napaka prej vrne JSON brez nastavljenih glav za ZIP. S tem manjkajoči izvirnik ali napaka finalizacije ne sproži prenosa.
- **Po začetku prenosa** uporabi cevovod z obravnavo napak in povratnim pritiskom. Če branje ali povezava odpove, prekini odziv oziroma uniči tok. Ne dopisuj JSON-a k ZIP-u. Odjemalec po prejemu celotnega telesa preveri tip in ujemanje velikosti Blob-a z `Content-Length`; šele nato sproži shranjevanje. Na poti Vercel–Render preveri, da posrednik ohrani to glavo in ZIP pošlje brez dodatnega vsebinskega kodiranja. Manjkajoča glava, neujemanje, napaka branja ali preklic preprečijo shranjevanje.
- Zaprtje povezave pred uspešnim koncem ali potek časa naj prek skupnega signala prekine aktivne bralne in pisalne tokove. V zaključni obravnavi po zaprtju tokov zapri ročaje, izbriši samo datoteko in mapo tega zahtevka ter sprosti mesto izvoza. Za trd izklop procesa predvidi čiščenje zastarelih map, ki pripadajo izključno izvozu, z dovolj dolgim pragom glede na najdaljši dovoljeni čas izvoza. Pri tem preskoči aktivne mape.

## 8. Uporabniški vmesnik in tiskanje

- Dodaj stran `/invoice-archive` in povezavo v navigaciji za računovodjo. Podjetja poišči po obstoječem straniščenem `GET /api/clients` z aktivnimi strankami. Obrazec uporabi dva datumska vnosa, prikaz napak ob poljih, stanje priprave in možnost preklica prek `AbortController`. `apiFetch` kliče relativno pot. Obravnavaj `204`, JSON napake in posredniške napake, ki lahko vsebujejo HTML. Za uspešen prenos uporabi začasen URL Blob in ga po sprožitvi prenosa sprosti. Na odjemalcu se hrani največ en ZIP, zato je 100 MiB tudi pomembna meja za brskalnik.
- Dodaj zaščiteno stran za ogled posameznega izvirnika, dosegljivo iz »Mojih računov«, seznama plačil in pregleda računa. Uporabi obstoječi GET za podrobnosti in zaščiteni prenos dokumenta. Vloge za tisk določa dostop do dokumenta v zaledju. Za uporabnika stranke je prikaz samo za branje, brez vstopa v računovodski obrazec za potrditev.
- **PDF:** `DocumentViewer` za predogled obdrži `iframe`. Dejanje »Odpri za tiskanje« iz že naloženega Blob URL-ja prek neposrednega uporabniškega klika odpre PDF v samostojnem zavihku Chrome ali Edge. Uporabnik uporabi ikono tiskalnika v vgrajenem pregledovalniku. Načrt se izogne odvisnosti od programskega dostopa do notranjosti vgrajenega PDF pregledovalnika. Če nastavitve brskalnika PDF prenesejo ali je pregledovalnik onemogočen, uporabniku ponudi shranjevanje izvirnika in tiskanje po odprtju PDF-ja. URL naj živi dovolj dolgo za nalaganje in tisk ter se sprosti ob zaprtju oziroma odstranitvi lastnika, ko ga zavihek več ne potrebuje.
- **JPEG in PNG:** v namenskem prikazu počakaj na uspešno dekodiranje slike in omogoči gumb »Natisni«, ki kliče `window.print()`. S slogom `@media print` skrij navigacijo in gumbe, omeji sliko na tiskljivo širino in višino ter ohrani razmerje stranic. Preveri pokončne in ležeče slike ter sporočilo pri neuspešnem nalaganju. Blob URL naj pripada trenutnemu dokumentu. Zamenjava dokumenta ali odhod s strani prekine tekoče nalaganje in sprosti URL-je, ki se ne uporabljajo več.

## 9. Predvidene datoteke

| Področje | Predvideni poseg v fazi implementacije |
| --- | --- |
| Zaledje | `backend/src/routes/clients.ts` za pot in preslikavo napak, novi `backend/src/invoiceArchive.ts` za izbor, poimenovanje in izdelavo ZIP-a ter `backend/src/invoiceArchiveCsv.ts` za CSV. Ponovna uporaba `backend/src/storage.ts`, `access.ts` in `middleware/auth.ts`. |
| Zaledni testi | `backend/src/routes/invoiceArchive.test.ts` za HTTP, `backend/src/invoiceArchive.test.ts` za pripravo, napake in čiščenje ter `backend/src/invoiceArchiveCsv.test.ts` za format in varnost. |
| Odjemalec | Novi `frontend/src/pages/InvoiceArchivePage.tsx` in `InvoiceDocumentPage.tsx`, registracija poti v `main.tsx`, povezava v `Layout.tsx`, vstopne povezave v `MyInvoicesPage.tsx`, `PaymentsPage.tsx` in `ReviewPage.tsx`, dopolnjen `DocumentViewer.tsx` in tiskalni slogi v `index.css`. Testi ob straneh oziroma komponentah. |
| Odvisnosti | `backend/package.json` in `backend/package-lock.json`. |

## 10. Odvisnosti in projektna navodila

- Predlagana produkcijska odvisnost je **Archiver**. Sprejema Node tokove in omogoča določitev imen posameznih vnosov, način STORE in finalizacijo ZIP-a. To omogoča uporabo obstoječe shrambe brez nalaganja celotnih izvirnikov v pomnilnik. Pri izbiri različice preveri podporo za Node.js 22, ESM, dobavljene TypeScript tipe in varnost odvisnosti. `@types/archiver` dodaj samo ob potrebi in preveri ujemanje različic. Standardni moduli Node.js pokrijejo začasne datoteke, tokove in SHA-256. [Archiver](https://github.com/archiverjs/node-archiver) · [Archiver API](https://www.archiverjs.com/docs/archiver/)
- Fiksna shema devetih stolpcev omogoča majhen namenski zapisovalnik CSV z enotskimi testi. Tiskanje uporablja funkcije brskalnika. Pri integracijskem preverjanju ZIP uporabi neodvisen bralnik ZIP, po potrebi kot razvojno odvisnost, ki deluje na Windows in Linuxu.
- `add-api-endpoint` pokriva pogodbo, preverjanje dostopa in vzorce napak. `write-tests` pokriva testno okolje, `createWorld()` in izolacijo strank. Predlagana dopolnitev prvega skilla je kratko navodilo za datotečne odzive, ki preverijo zaključek priprave pred glavami, prekinejo tok po napaki med prenosom in testirajo čiščenje. Predlagana dopolnitev drugega je preverjanje binarnih odzivov z neodvisnim bralnikom ter simulacija prekinitve odjemalca. Poseben skill ali pravilo za to zgodbo ni potrebno. [Projektna navodila](../../../AGENTS.md)

## 11. Načrt testov

- **Vitest v zaledju:** prestopna leta, neveljavni datumi in meje brez premika časovnega pasu, varna imena in kolizije po krajšanju, velikosti tik pod, na in nad obema mejama, BOM, CRLF, devet stolpcev, decimalna vejica, dolge identifikacijske vrednosti, praznine in nevtralizacija nevarnih predpon. Preveri, da sta legitimni negativni znesek in številka računa z vodilnimi ničlami pravilno serializirana.
- **Supertest in namenska lokalna baza:** `401`, `403`, `404` za nedodeljeno in neaktivno stranko, neveljavni datumi, `204`, `422`, `429` in `503`. Odpri dejanski ZIP z neodvisnim bralnikom ter preveri poti, celovitost in bajte vseh treh formatov, CSV in odsotnost dokazil. Pokrij vse statuse, vključni meji, enodnevni interval, račune brez datuma izdaje, preklic dodelitve med pripravo ter zavrnitev sosednje stranke. Uporabi sintetične podatke in obstoječe testne vzorce.
- **Napake tokov:** simuliraj manjkajoč zapis in datoteko, napako sredi branja, napačno velikost ali SHA-256, opozorilo Archiverja, napako med finalizacijo oziroma pisanjem in polno začasno shrambo. V vseh primerih pred pripravo odziva preveri, da ni `200` ali glav ZIP. Z dejansko HTTP povezavo preveri prekinitev med pripravo in med pošiljanjem, nedokončan odziv, zapiranje tokov ter čiščenje in sprostitev omejitve sočasnosti.
- **Vitest v odjemalcu:** preveri zaščito poti, validacijo in izbiro stranke, pravilni prikaz napak in `204`, preklic, odziv posrednika HTML, napačen tip oziroma velikost ter sprožitev prenosa samo po prejemu veljavnega telesa. Pri pregledovalniku preveri vidnost dejanj glede na format in pripravljenost dokumenta.
- **Ročno:** v Chrome in Edge natisni večstranski PDF, pokončni in ležeči JPEG ter PNG. Preveri preklic, blokirana okna in nastavitev zunanjega PDF pregledovalnika. V Excelu 365 s slovenskimi nastavitvami preveri neposredno odpiranje, uvoz besedilnih stolpcev, slovenske znake, decimalno vejico, nevarne predpone z neškodljivimi testnimi vrednostmi in vedenje po ponovnem shranjevanju.

## 12. CI/CD, deployment in uvedbeno preverjanje

Obstoječi CI uporablja Node.js 22, ločeno testno bazo, `npm ci`, teste in gradnjo. Renderjeva slika namesti produkcijske odvisnosti z `npm ci --omit=dev`, zato mora biti Archiver med produkcijskimi odvisnostmi. Posegi v cevovode, Dockerfile in Vercel rewrite niso predvideni. Novi frontend uporabi novo pot API po uvedbi backenda v obstoječem vrstnem redu. V fazi implementacije izvedi lint, teste, coverage in build v obeh paketih ter preverjanje oblikovanja backenda skladno z AGENTS.md. [CI/CD](../../../.github/workflows/ci-cd.yml) · [Dockerfile](../../../backend/Dockerfile)

Omejitvi 1000 računov in 100 MiB sta razumni začetni meji za pretočno pripravo s predlagano sočasnostjo in načinom STORE. Iz repozitorija ni mogoče potrditi prostega prostora za začasne datoteke, dejanske zmogljivosti primerka Render ali obnašanja celotne poti pri 100 MiB. Privzeti datotečni sistem Renderja je začasen, kar ustreza začasnemu ZIP-u. Razpoložljivost izvirnikov je še naprej odvisna od obstoječe nastavitve `UPLOAD_DIR` in trajnosti shrambe izvirnikov. [Render Persistent Disks](https://render.com/docs/disks) · [Vercel Rewrites](https://vercel.com/docs/routing/rewrites)

Pred uvedbo na pooblaščenem testnem okolju s sintetičnimi dokumenti izmeri prosti prostor, porabo pomnilnika in CPU, čas do prvega bajta, trajanje prenosa, čiščenje in ohranitev dolžine odgovora prek Vercela. Preveri hladen zagon, obe meji ločeno in skupaj, dva sočasna izvoza, običajne zahteve za račune med izvozom ter počasnega odjemalca. Preveri tudi, da datotečni API in dostop do starih računov delujeta po namestitvi. Če meritve ne potrdijo dovolj rezerve, znižaj začetno mejo ali sočasnost pred uporabo v produkciji.

## 13. Odprte potrditve

- Z meritvami potrdi začetni meji, sočasnost na instanco in časovna praga za pripravo ter pošiljanje. Če je instanc več, upoštevaj, da predlagana omejitev velja na proces.
- V ciljnem Excelu potrdi zaščitno predpono za vse oblike začetkov in postopek uvoza. Če bo CSV uvažal tudi računovodski program, preveri njegovo obravnavo zaščitne predpone.
- Potrdi vedenje tiska PDF pri nastavitvah Chrome in Edge, ki se uporabljajo pri uporabnikih, ter tisk slik na običajne velikosti papirja.
