# 002 – Naloge za izvoz arhiva stranke

Izhodišče sta [potrjena specifikacija](spec.md) in [tehnični načrt](plan.md). F1–F7 označujejo funkcionalne zahteve, SK1–SK7 pa oštevilčene sprejemne kriterije. Poti so relativne glede na koren projekta, razen datotek specifikacije v tej mapi.

Vse naloge so odprte. Samodejne integracijske teste izvajaj samo v potrjenem namenskem lokalnem okolju s sintetičnimi računi. Ročna preverjanja označi kot dokončana po zabeleženem izidu. Upoštevaj [AGENTS.md](../../../AGENTS.md), projektna pravila ter skilla `add-api-endpoint` in `write-tests`. Spremembe Prisma sheme, nove migracije in posegi v konfiguracijo CI/CD so zunaj obsega.

## Faza 1 – Priprava okolja

- [x] **T01 – Potrdi namensko lokalno testno okolje** (potrditev okolja)
  - Datoteke — `backend/vitest.config.ts`, `backend/prisma.config.ts`, `docker-compose.yml` (referenca).
  - Odvisnosti — brez.
  - Dokončano, ko — Potrjen je namenski lokalni PostgreSQL 17 s sintetičnimi podatki in začasno mapo za dokumente. Gostitelj, baza in vloga so preverjeni brez razkritja skrivnosti. Obstoječe migracije in generiranje odjemalca se po potrebi izvedejo v potrjenem okolju. Izvorne datoteke s poverilnicami se ne berejo ali kopirajo.
  - Zahteve in kriteriji — [F1–F7](spec.md#3-funkcionalne-zahteve).

- [x] **T02 – Zabeleži izhodiščno stanje in preverjanja** (avtomatizirano)
  - Datoteke — `AGENTS.md`, oba `package.json`, obstoječi testi in CI kot referenca.
  - Odvisnosti — T01.
  - Dokončano, ko — Zabeleženi so veja, začetne spremembe, različice izvajalnega okolja in rezultati obstoječih lintov, testov ter gradnje. Morebitne predhodne napake so dokumentirane ločeno od novih regresij.
  - Zahteve in kriteriji — [F1–F7](spec.md#3-funkcionalne-zahteve).

- [ ] **T03 – Preveri in namesti odvisnosti za arhiviranje** (avtomatizirano)
  - Datoteke — `backend/package.json`, `backend/package-lock.json`.
  - Odvisnosti — T02.
  - Dokončano, ko — Izbrani Archiver deluje z Node.js 22, ESM in TypeScript. Tipi so dodani ob potrebi. Neodvisen bralnik ZIP za teste je preverjen na Windows in Linuxu. Zaklep odvisnosti je usklajen in produkcijski npm ci namesti Archiver.
  - Zahteve in kriteriji — [F3–F6](spec.md#3-funkcionalne-zahteve).

### Evidenca preverjanj faze 1

- **T01** — Docker CLI 29.8.2 je dosegljiv, dostop do strežnika Docker pa je zavrnjen. Na `127.0.0.1:5432` se odziva TCP storitev, njena identiteta in namenska testna baza še nista potrjeni. Konfiguracija Vitest zaledja neposredno naloži korenski `.env` in za dokumente nastavi začasno mapo. Preverjanje je bilo omejeno na konfiguracijo, stanje orodja in dosegljivost vrat.
- **T02** — Veja `feature/invoice-archive-export`, Node.js 24.21.0 in npm 11.19.0. Na frontendu so uspeli lint s štirimi opozorili v obstoječem generiranem poročilu pokritosti, testi (28/28), ponovitev s pokritostjo (93,19 % vrstic) in build. Na backendu so uspeli lint, `format:check` in build. Backend testa in pokritost ostajata odprta do potrditve T01.
- **T03** — Izbrana kandidata sta Archiver 8.0.0 (ESM, deklarirani Node.js 18+) in neodvisni bralnik yauzl 3.4.0. Za TypeScript je treba preveriti ustrezni deklaraciji. Dostop npm do registra je vrnil `EACCES`, ponovitev namestitve z razširjenimi dovoljenji pa se ni zagnala zaradi napake priprave izvajalnega okolja. Namestitev, zaklep odvisnosti in dejanski preizkus z Node.js 22 so odprti. [Izdaje Archiverja](https://github.com/archiverjs/node-archiver/releases)

- **Ponovno preverjanje T01–T02** — Uporabnik je potrdil namenski kontejner PostgreSQL 17 na `127.0.0.1:55432`; seja doseže vrata, dostop do Dockerjevega strežnika pa je še zavrnjen. Prejšnja testna kopija ima ločeno konfiguracijo Vitest, ki ne nalaga korenskega `.env`. Backend lint, `format:check` in build so ponovno uspeli. Z ločeno konfiguracijo in povsem sintetičnimi vrednostmi je uspelo 45 enotskih testov brez dostopa do baze. Poskus širšega zagona brez testnih spremenljivk se je ustavil pri validaciji konfiguracije. Integracijski testi in polna pokritost čakajo na potrditev dejanske baze in vloge s povezavo na namenska vrata.
- **Ponovno preverjanje T03** — Potrjeni sta uporabnikovi namestitvi `archiver@8.0.0` med produkcijskimi in `yauzl@3.4.0` med razvojnimi odvisnostmi. Zaklep ne spreminja različic obstoječih paketov. Uvoz ESM in izdelava ter neodvisno branje ZIP-a sta uspela na Node.js 24.21.0. Paketa ne vsebujeta deklaracij TypeScript, zato sta za strogo tipizirane uvoze potrebna `@types/archiver` in `@types/yauzl`. Poskus namestitve deklaracij se zaradi napake priprave razširjenega izvajalnega okolja ni zagnal. Dejanski preizkus na Node.js 22 in Linuxu ostaja odprt.

- **Potrditev uporabnika in dodatno preverjanje T01–T03** — Uporabnik je znotraj namenskega kontejnerja potrdil bazo `fakturto_registration_t01`, vlogo `fakturto_test` in PostgreSQL 17.12. Ločena konfiguracija Vitest iz trenutnega backenda na veji `feature/invoice-archive-export` odkrije vseh 13 testnih datotek, vključno z integracijskimi. Začasni zaganjalnik zahteva natančen lokalni cilj, ga preveri s poizvedbo prek Node.js, nato ustvari prazno ločeno shrambo in zažene teste ter coverage. Preverjeno je, da napačen cilj zavrne pred zagonom. Pravilna povezava iz Node.js in celotni zagon čakata na lokalni vnos poverilnice. Backend lint, oblikovanje in build so uspešni. Nameščeni so vsi štirje paketi ZIP in deklaracij. Na Windows je z Node.js 22.23.5 uspela izdelava in neodvisno branje ZIP-a prek ESM, TypeScript 6.0.3 pa je v strogem načinu NodeNext uspešno preveril oba uvoza. Linux in produkcijski `npm ci` ostajata za preverjanje.

- **Zaključek T01–T02** — Uporabnikov zagon prek varovanega zaganjalnika je potrdil namensko lokalno povezavo PostgreSQL 17.12 na `127.0.0.1:55432` in uporabil ločeno začasno shrambo dokumentov. Pred implementacijo izvoza sta običajni zagon in zagon s pokritostjo uspešno zaključila 13/13 testnih datotek in 123/123 backend testov. Pokritost zaledja je 89,36 % stavkov, 82,23 % vej, 96,46 % funkcij in 90,25 % vrstic.
- **Odprti del T03** — Namestitev `archiver@8.0.0`, `yauzl@3.4.0`, `@types/archiver@8.0.0` in `@types/yauzl@3.4.0` je potrjena. Windows, Node.js 22.23.5 in strogi TypeScript NodeNext so preverjeni. Linux in produkcijski `npm ci` še nista preverjena.

## Faza 2 – Backend

- [x] **T04 – Validiraj vhod izvoza**
  - Datoteke — `backend/src/routes/clients.ts`.
  - Odvisnosti — T02.
  - Dokončano, ko — Zod preveri UUID in natanko po en parameter from in to v obliki YYYY-MM-DD. Zavrne neveljavne dni, obrnjeni interval, ponovitve in neznane parametre. Primerjava uporablja UTC koledarske dneve.
  - Zahteve in kriteriji — [F1–F2](spec.md#3-funkcionalne-zahteve) · [SK2](spec.md#5-sprejemni-kriteriji).

- [x] **T05 – Uveljavi dostop do izvoza**
  - Datoteke — `backend/src/routes/clients.ts`, `backend/src/invoiceArchive.ts`; ponovna uporaba `access.ts` in `middleware/auth.ts`.
  - Odvisnosti — T04.
  - Dokončano, ko — Dostop ima aktiven računovodja za aktivno, dodeljeno stranko. Nevidna in neaktivna stranka vrneta enak odziv kot neobstoječa. Pred pošiljanjem se ponovno preverijo vloga, aktivnost in dodelitev.
  - Zahteve in kriteriji — [F1](spec.md#3-funkcionalne-zahteve) · [SK5](spec.md#5-sprejemni-kriteriji).

- [x] **T06 – Izberi račune in izvirnike**
  - Datoteke — `backend/src/invoiceArchive.ts`.
  - Odvisnosti — T04, T05.
  - Dokončano, ko — V kratkem doslednem posnetku so izbrani le računi stranke z datumom izdaje med vključenima mejama, vseh statusov, ter pripadajoči dokumenti ORIGINAL. Branje metapodatkov je omejeno. Stabilni vrstni red omogoča ponovljiv rezultat. Manjkajoči izvirnik je napaka. Transakcija se zapre pred branjem datotek.
  - Zahteve in kriteriji — [F2–F3, F6](spec.md#3-funkcionalne-zahteve) · [SK1, SK3, SK6](spec.md#5-sprejemni-kriteriji).

- [x] **T07 – Sestavi varne poti v arhivu**
  - Datoteke — `backend/src/invoiceArchive.ts`.
  - Odvisnosti — T06.
  - Dokončano, ko — Poti uporabljajo leto in mesec izdaje ter dogovorjeno ime s končnico iz MIME. Čiščenje in krajšanje ohranita varne segmente za Windows. Manjkajoča dela imata nadomestni vrednosti, kolizije po normalizaciji ali krajšanju pa stabilno pripono.
  - Zahteve in kriteriji — [F3–F4](spec.md#3-funkcionalne-zahteve) · [SK3](spec.md#5-sprejemni-kriteriji).

- [x] **T08 – Sestavi CSV in zaščiti besedilna polja**
  - Datoteke — `backend/src/invoiceArchiveCsv.ts`.
  - Odvisnosti — T06.
  - Dokončano, ko — CSV ima BOM, UTF-8, podpičje, CRLF, devet stolpcev in eno vrstico na račun. Citiranje, ISO datumi, decimalna vejica in zaščita pred formulami sledijo načrtu. Identifikatorji se ne pretvorijo v števila ali formule. Predpona tveganih polj je dokumentirana in preverjena še v T24.
  - Zahteve in kriteriji — [F5](spec.md#3-funkcionalne-zahteve) · [SK4](spec.md#5-sprejemni-kriteriji).

- [x] **T09 – Omeji izvoz in obremenitev**
  - Datoteke — `backend/src/invoiceArchive.ts`, `backend/src/routes/clients.ts`.
  - Odvisnosti — T05, T06.
  - Dokončano, ko — Uveljavi se meja 1000 računov in 100 MiB izvirnikov iz metapodatkov ter dejanskih bajtov. Omejena sta tudi CSV in izhod. En aktiven izvoz na računovodjo in dva na proces, brez čakalne vrste. Čas priprave in prenosa je omejen. Meje se izmerijo v T26.
  - Zahteve in kriteriji — [F1, F3, F6](spec.md#3-funkcionalne-zahteve) · [SK5–SK6](spec.md#5-sprejemni-kriteriji).

- [x] **T10 – Pretočno sestavi in dokončaj ZIP**
  - Datoteke — `backend/src/invoiceArchive.ts`; ponovna uporaba `storage.ts`.
  - Odvisnosti — T03, T07–T09.
  - Dokončano, ko — Zaporedni tokovi izvirnikov se z načinom STORE zapišejo v zasebno začasno datoteko. Velikost in SHA-256 ustrezata metapodatkom. Opozorilo Archiverja je napaka. Arhiv je pripravljen šele po finalizaciji, končanem cevovodu, zaprtju datoteke in preverjanju števila vnosov.
  - Zahteve in kriteriji — [F3–F6](spec.md#3-funkcionalne-zahteve) · [SK3–SK4, SK6](spec.md#5-sprejemni-kriteriji).

- [x] **T11 – Obravnavaj prekinitve in počisti začasne vire**
  - Datoteke — `backend/src/invoiceArchive.ts`, `backend/src/routes/clients.ts`.
  - Odvisnosti — T09–T10.
  - Dokončano, ko — Napaka, časovna omejitev ali zaprtje povezave prekine tokove, zapre ročaje, odstrani začasne datoteke in sprosti mesto. Čiščenje zastarelih map je omejeno na izvozne mape in preskoči aktivne.
  - Zahteve in kriteriji — [F6](spec.md#3-funkcionalne-zahteve) · [SK6](spec.md#5-sprejemni-kriteriji).

- [x] **T12 – Priklopi REST API in dokončan prenos**
  - Datoteke — `backend/src/routes/clients.ts`, `backend/src/invoiceArchive.ts`.
  - Odvisnosti — T04–T11.
  - Dokončano, ko — GET pot vrne dogovorjene statuse in glave iz načrta. Napaka priprave vrne JSON pred ZIP glavami. Samo dokončan arhiv se po ponovni avtorizaciji pošlje z natančno dolžino. Napaka po začetku prenosa prekine povezavo brez dodajanja JSON-a.
  - Zahteve in kriteriji — [F1–F6](spec.md#3-funkcionalne-zahteve) · [SK1–SK6](spec.md#5-sprejemni-kriteriji).

### Evidenca preverjanj faze 2

- Na Windows z Node.js 22.23.5 je uspelo 20/20 ciljnih testov novih modulov. Priprava arhiva uporablja simulirano bazo in nadzorovane tokove izvirnikov. Neodvisni bralnik preveri ZIP. Preverjeni so tudi napaka med branjem, neujemanje SHA-256 in preklic priprave.
- Backend `npm.cmd run lint`, `npm.cmd run format:check` in `npm.cmd run build` so uspeli po implementaciji. Integracijski zagon nove HTTP poti na namenski bazi ter celovita preverjanja iz faze 4 ostajajo odprta. Rezultati faze 1 se nanašajo na izhodiščno stanje pred backend spremembami.
- Izvedbene meje so največ 4000 izvirnikov, 4 MiB CSV in 108 MiB ZIP poleg potrjenih mej 1000 računov in 100 MiB izvirnikov. Priprava ima 90-sekundni rok, prenos pa 120-sekundnega. Ustreznost mej v okolju Vercel–Render ter uvoz zaščitenih vrednosti v Excelu se potrdita v fazi 4.

## Faza 3 – Frontend

- [x] **T13 – Izdelaj obrazec za izbor stranke in obdobja**
  - Datoteke — `frontend/src/pages/InvoiceArchivePage.tsx`.
  - Odvisnosti — T04, T05.
  - Dokončano, ko — Straniščeni izbor iz obstoječega API-ja prikazuje aktivne dodeljene stranke. Dva označena datumska vnosa podpirata enodnevni interval. Neveljaven obrazec prikaže napake ob poljih pred oddajo.
  - Zahteve in kriteriji — [F1–F2](spec.md#3-funkcionalne-zahteve) · [SK1–SK2](spec.md#5-sprejemni-kriteriji).

- [x] **T14 – Dodaj zanesljiv prenos, stanje in preklic**
  - Datoteke — `frontend/src/pages/InvoiceArchivePage.tsx`; ponovna uporaba `frontend/src/auth.tsx`.
  - Odvisnosti — T12–T13.
  - Dokončano, ko — apiFetch prejme in preveri celoten ZIP, njegov tip ter dolžino pred shranjevanjem. Med pripravo prepreči drugi klik in ponudi preklic. Obravnava prazen rezultat, JSON, napako posrednika in prekinitev. Začasni URL se sprosti.
  - Zahteve in kriteriji — [F3–F6](spec.md#3-funkcionalne-zahteve) · [SK3–SK6](spec.md#5-sprejemni-kriteriji).

- [x] **T15 – Izdelaj zaščiten predogled izvirnika**
  - Datoteke — `frontend/src/pages/InvoiceDocumentPage.tsx`, `frontend/src/components/DocumentViewer.tsx`.
  - Odvisnosti — T02.
  - Dokončano, ko — Predogled samo za branje pridobi podatke in izvirnike prek obstoječih zaščitenih API-jev. Prikaže le izvirnike, pri zamenjavi ali odhodu prekine nalaganje in sprosti neuporabljene URL-je.
  - Zahteve in kriteriji — [F7](spec.md#3-funkcionalne-zahteve) · [SK7](spec.md#5-sprejemni-kriteriji).

- [x] **T16 – Dodaj tiskanje PDF-ja in slik**
  - Datoteke — `frontend/src/components/DocumentViewer.tsx`, `frontend/src/pages/InvoiceDocumentPage.tsx`, `frontend/src/index.css`.
  - Odvisnosti — T15.
  - Dokončano, ko — Klik za PDF odpre naloženi dokument v pregledovalniku brskalnika. JPEG in PNG se po dekodiranju natisneta prek window.print, brez navigacije in z ohranjenim razmerjem stranic. Upoštevane so nastavitve in napake pregledovalnika.
  - Zahteve in kriteriji — [F7](spec.md#3-funkcionalne-zahteve) · [SK7](spec.md#5-sprejemni-kriteriji).

- [x] **T17 – Poveži poti in vidnost dejanj**
  - Datoteke — `frontend/src/main.tsx`, `Layout.tsx`, `pages/MyInvoicesPage.tsx`, `pages/PaymentsPage.tsx`, `pages/ReviewPage.tsx` v `frontend/src/`.
  - Odvisnosti — T13–T16.
  - Dokončano, ko — Navigacija in pot izvoza sta omejeni na računovodjo. Predogled je iz obstoječih seznamov dosegljiv uporabnikom z dostopom do dokumenta, brez podelitve pravice do urejanja ali izvoza.
  - Zahteve in kriteriji — [F1, F7](spec.md#3-funkcionalne-zahteve) · [SK5, SK7](spec.md#5-sprejemni-kriteriji).

### Evidenca preverjanj faze 3

- Na voljo sta računovodska pot `/invoice-archive` in prijavna pot `/invoices/:id/document` za ogled in tiskanje izvirnika po obstoječih pravilih API-ja. Odjemalec zahteva pravilen MIME in celotno dolžino ZIP-a tudi, če posrednik vrne uspešen HTTP status.
- Frontend lint je uspel s štirimi obstoječimi opozorili iz generirane mape `coverage/`. Običajni zagon in zagon s pokritostjo sta uspešno zaključila 5/5 datotek in 40/40 testov. Pokritost vrstic je 89,31 %. Frontend build je uspel.
- Ročni tisk PDF, JPEG in PNG v Chrome in Edge, uvoz v Excel ter zmogljivost in ohranitev `Content-Length` prek Vercela in Renderja ostajajo odprti.

## Faza 4 – Testiranje

- [x] **T18 – Dodaj enotske teste zaledja** (avtomatizirano)
  - Datoteke — `backend/src/invoiceArchive.test.ts`, `backend/src/invoiceArchiveCsv.test.ts`.
  - Odvisnosti — T07–T11.
  - Dokončano, ko — Vitest preveri varna imena, kolizije, omejitve pri mejnih vrednostih, kodiranje in format CSV, manjkajoče vrednosti, ohranitev identifikatorjev ter nevtralizacijo formul.
  - Zahteve in kriteriji — [F3–F6](spec.md#3-funkcionalne-zahteve) · [SK3–SK4, SK6](spec.md#5-sprejemni-kriteriji).

- [x] **T19 – Preveri pogodbo API-ja in izolacijo strank** (avtomatizirano)
  - Datoteke — `backend/src/routes/invoiceArchive.test.ts`, `backend/src/test/fixtures.ts` (ponovna uporaba).
  - Odvisnosti — T01, T12.
  - Dokončano, ko — Supertest preveri uspeh, 204, zavrnjene datume tudi na koledarskih mejah, 401, 403, 404, 422, 429 in 503. Pokrije izvoz za drugo stranko, neaktivno stranko in spremembo dodelitve ali vloge med pripravo.
  - Zahteve in kriteriji — [F1–F2, F6](spec.md#3-funkcionalne-zahteve) · [SK1–SK2, SK5–SK6](spec.md#5-sprejemni-kriteriji).

- [x] **T20 – Preveri dejansko vsebino ZIP in CSV** (avtomatizirano)
  - Datoteke — `backend/src/routes/invoiceArchive.test.ts`.
  - Odvisnosti — T03, T12, T19.
  - Dokončano, ko — Neodvisni bralnik odpre arhiv in preveri poti, bajte PDF, JPEG in PNG, velikost odgovora, odsotnost dokazil ter CSV z eno vrstico na račun. Primeri pokrijejo obe vključni meji, enodnevni interval, vse statuse, izločitev računov brez datuma in odsotnost tujih zapisov.
  - Zahteve in kriteriji — [F2–F5](spec.md#3-funkcionalne-zahteve) · [SK1, SK3–SK5](spec.md#5-sprejemni-kriteriji).

- [x] **T21 – Preveri napake shrambe in finalizacije** (avtomatizirano)
  - Datoteke — `backend/src/invoiceArchive.test.ts`, `backend/src/routes/invoiceArchive.test.ts`.
  - Odvisnosti — T11–T12.
  - Dokončano, ko — Simulirani so manjkajoč izvirnik, napaka med branjem, napačen SHA-256 ali velikost, opozorilo, napaka finalizacije in nedosegljiva ali polna shramba. Pred odgovorom ni uspešnega statusa niti ZIP glav pri nobeni od teh napak. Začasne mape in mesta so sproščeni.
  - Zahteve in kriteriji — [F6](spec.md#3-funkcionalne-zahteve) · [SK6](spec.md#5-sprejemni-kriteriji).

- [x] **T22 – Preveri prekinitev prek dejanske HTTP povezave** (avtomatizirano)
  - Datoteke — `backend/src/routes/invoiceArchive.test.ts`.
  - Odvisnosti — T11–T12.
  - Dokončano, ko — Prekinitvi med pripravo in po začetku pošiljanja ustavita tokove ter sprostita začasne datoteke in mesto izvoza. Odrezani odgovor ne vsebuje naknadnega JSON-a, naslednja zahteva pa lahko uspe.
  - Zahteve in kriteriji — [F6](spec.md#3-funkcionalne-zahteve) · [SK6](spec.md#5-sprejemni-kriteriji).

- [x] **T23 – Dodaj teste odjemalca** (avtomatizirano)
  - Datoteke — `frontend/src/pages/InvoiceArchivePage.test.tsx`, `frontend/src/pages/InvoiceDocumentPage.test.tsx`, `frontend/src/components/DocumentViewer.test.tsx`.
  - Odvisnosti — T13–T17.
  - Dokončano, ko — Vitest preveri obrazec, vloge in dostop, prazen rezultat, stanja, preklic ter zavrnitev napačnega tipa in dolžine. Shranjevanje se sproži le za uspešen ZIP. Tiskalna dejanja so odvisna od vrste in pripravljenosti dokumenta.
  - Zahteve in kriteriji — [F1–F7](spec.md#3-funkcionalne-zahteve) · [SK1–SK7](spec.md#5-sprejemni-kriteriji).

- [ ] **T24 – Potrdi format in varnost v Excelu 365** (ročno – uporabnik ali pooblaščeni preizkuševalec)
  - Datoteke — `docs/specs/002-invoice-archive-export/tasks.md` (evidenca).
  - Odvisnosti — T08, T20.
  - Dokončano, ko — V Excelu 365 s slovenskimi nastavitvami so dokumentirani neposredno odpiranje, uvoz številke računa, IBAN-a in sklica kot besedila, decimalna vejica ter nedelovanje formul za dogovorjene predpone, tudi ob ponovnem shranjevanju in odpiranju. Če zaščita odpove, je potrebna potrjena rešitev in ponovljen preizkus pred uvedbo.
  - Zahteve in kriteriji — [F5](spec.md#3-funkcionalne-zahteve) · [SK4](spec.md#5-sprejemni-kriteriji).

- [ ] **T25 – Potrdi tisk v Chrome in Edge** (ročno – uporabnik ali pooblaščeni preizkuševalec)
  - Datoteke — `docs/specs/002-invoice-archive-export/tasks.md` (evidenca).
  - Odvisnosti — T16, T17, T23.
  - Dokončano, ko — V obeh brskalnikih preizkuševalec natisne večstranski PDF, JPEG in PNG. Preveri merilo in orientacijo slik, preklic, blokirana okna in ravnanje z brskalnikovimi nastavitvami PDF-ja. Zabeleži različici in izide.
  - Zahteve in kriteriji — [F7](spec.md#3-funkcionalne-zahteve) · [SK7](spec.md#5-sprejemni-kriteriji).

- [ ] **T26 – Izmeri izvoz skozi Vercel in Render** (ročno – pooblaščeno testno okolje)
  - Datoteke — `docs/specs/002-invoice-archive-export/tasks.md` (evidenca).
  - Odvisnosti — T14, T19–T22.
  - Dokončano, ko — Na pooblaščeni testni namestitvi so s sintetičnimi računi preizkušeni obe meji ločeno in skupaj, hladen zagon, dva sočasna izvoza, običajne zahteve med izvozom in počasen prenos. Zabeleženi so poraba CPU in pomnilnika, prostor na disku, čas do prvega bajta, trajanje prenosa, Content-Length, odsotnost dodatnega kodiranja in čiščenje. Meritve potrdijo meje ali utemeljijo njihovo prilagoditev.
  - Zahteve in kriteriji — [F3–F6](spec.md#3-funkcionalne-zahteve) · [SK3, SK6](spec.md#5-sprejemni-kriteriji).

### Evidenca avtomatiziranih preverjanj faze 4

- **T18, T21, T22** — Brez povezave z bazo sta običajni zagon in zagon s pokritostjo uspešno zaključila 4/4 datotek in 81/81 backend testov. Zagon vključuje 36 testov modulov izvoza. Testi prek dejanske lokalne HTTP povezave z nadzorovanimi tokovi potrdijo prekinitvi med pripravo in po začetku prenosa, neuspešen prenos brez dodanega JSON-a ob napaki branja, odstranitev začasnega arhiva in uspešen ponovni izvoz. Preverjeni so manjkajoča datoteka, napačen SHA-256, opozorilo ter neuspešna finalizacija ZIP-a in napaka začasne shrambe. Pokritost vrstic tega podnabora je 90,57 %, modul arhiva ima 95,26 %, modul CSV pa 100 % vrstic.
- **T19, T20** — Uporabnik je z varovanim zaganjalnikom potrdil namensko bazo in uporabniško vlogo prek Node.js na vratih 55432 (PostgreSQL 17.12) ter ločeno začasno shrambo dokumentov. Navadni zagon in ponovni zagon s pokritostjo sta uspešno zaključila 16/16 backend testnih datotek in 171/171 testov. Uspešnih je vseh 12 integracijskih primerov nove poti, vključno s preverjanjem avtorizacije, statusov, izolacije strank in vsebine ZIP-a z yauzl. Ponovna avtorizacija ob preklicu dodelitve je preverjena tudi v lokalnem HTTP testu z nadzorovanimi tokovi.
- **Celotna pokritost backenda** — 90,23 % stavkov, 81,79 % vej, 97,29 % funkcij in 91,92 % vrstic. Pokritost vrstic je 95,78 % za `invoiceArchive.ts`, 100 % za `invoiceArchiveCsv.ts` in 95,65 % za `routes/invoiceArchive.ts`. Skupaj s 55 frontend testi je uspešnih 226 testov, kar je 75 več od izhodišča.
- **T23** — Običajni zagon in pokritost frontenda sta uspešno zaključila 6/6 datotek in 55/55 testov. Pokritost je 87,21 % stavkov, 79,10 % vej, 81,98 % funkcij in 90,23 % vrstic. Izhodiščnih 93,19 % vrstic pomeni 178/191 vrstic, prejšnjih 89,31 % pa 326/365 vrstic. Dodana funkcionalnost je povečala merjeni obseg in število pokritih vrstic. Dopolnjeni testi pokrivajo 98,26 % vrstic strani izvoza.
- Lint in build sta uspela v obeh paketih. Backend `format:check` in preverjanje oblikovanja treh frontend testnih datotek s Prettierjem sta uspela. Frontend nima skripte `format:check`. Frontend lint še vedno poroča štiri opozorila v generiranem poročilu pokritosti. Ročni T24–T26 so odprti.

### Evidenca lokalnega ročnega preizkusa US-16

- Uporabnik je potrdil prijavo računovodje, dostop do strani **Izvoz arhiva**, izbiro stranke in obdobja, uspešen prenos ZIP-a ter pravilno strukturo map in vsebino arhiva in `racuni.csv`.
- Uporabnik je potrdil ogled in tiskanje preizkušenega računa, odziv pri praznem obdobju in obravnavo manjkajočih izvirnikov. Format in brskalnik preizkušenega računa nista navedena.
- Ta preizkus ne potrjuje vseh formatov in ciljnih brskalnikov, uvoza v ciljni Excel ali posebnih primerov zaščite pred formulami. Meritve Vercel–Render niso bile izvedene. T24–T26 ostajajo odprte.

## Faza 5 – Dokumentacija in izboljšanje agentnega okolja

- [ ] **T27 – Dokumentiraj uporabo in omejitve izvoza**
  - Datoteke — `README.md`, `frontend/src/pages/InvoiceArchivePage.tsx`.
  - Odvisnosti — T14, T16, T24–T26.
  - Dokončano, ko — Navodila pokrijejo vlogo, izbiro obdobja, vsebino ZIP-a, potrjene meje, napake, tiskanje in uvoz v Excel. Pojasnjeni so samodejne pretvorbe ter pomen in ravnanje z varnostno predpono.
  - Zahteve in kriteriji — [F1–F7](spec.md#3-funkcionalne-zahteve) · [SK1–SK7](spec.md#5-sprejemni-kriteriji).

- [x] **T28 – Dopolni skill za datotečne odzive**
  - Datoteke — `.agents/skills/add-api-endpoint/SKILL.md`.
  - Odvisnosti — T12, T21–T22.
  - Dokončano, ko — Skill opiše preverjanje priprave pred ZIP glavami, napako pred in po začetku prenosa ter čiščenje virov. Zabeležen razlog je preprečevanje navidezno uspešnega delnega prenosa.
  - Zahteve in kriteriji — [F6](spec.md#3-funkcionalne-zahteve) · [SK6](spec.md#5-sprejemni-kriteriji).

- [x] **T29 – Dopolni skill za testiranje binarnih prenosov**
  - Datoteke — `.agents/skills/write-tests/SKILL.md`.
  - Odvisnosti — T20–T22.
  - Dokončano, ko — Skill opiše preverjanje glav in bajtov z neodvisnim bralnikom, simulacijo napak ter prekinitev prek dejanske HTTP povezave. Zabeležen razlog je preverjanje celovitosti arhiva in sproščanja virov, česar sam status odziva ne potrdi.
  - Zahteve in kriteriji — [F3–F6](spec.md#3-funkcionalne-zahteve) · [SK3–SK6](spec.md#5-sprejemni-kriteriji).

### Evidenca dokumentacije in razlogi za Pull Request

- **T27** — README opisuje uporabo, dovoljenja, vsebino ZIP-a in CSV-ja, uvoz v Excel, tiskanje, uveljavljene meje, napake in varno lokalno testiranje. Potrjeni avtomatizirani in lokalni ročni rezultati so ločeni od odprtih preverjanj. Naloga čaka na T24–T26 in uskladitev dokumentacije z njihovimi izidi.
- **T28** — Dopolnitev skilla `add-api-endpoint` opisuje dostop, glave, dokončanje datoteke pred začetkom uspešnega odziva, pretočni prenos ter čiščenje. Razlog za dopolnitev je preprečevanje navidezno uspešnega prenosa delne datoteke.
- **T29** — Dopolnitev skilla `write-tests` opisuje binarno branje odziva, neodvisno pregledovanje ZIP-a, izolacijo testnih podatkov, napake shrambe in prekinitve prek dejanske HTTP povezave. Razlog je preverjanje bajtov, celovitosti, izolacije in sprostitve virov poleg statusa odziva.
- Uporabnik je uporabil popravek UTF-8. Končni diff potrjuje pravilne šumnike in ohranitev obstoječih navodil v obeh skillih.

## Faza 6 – Končno preverjanje

- [ ] **T30 – Zaženi lint in preverjanje oblikovanja** (avtomatizirano)
  - Datoteke — oba `package.json`, izvorna koda obeh paketov (preverjanje).
  - Odvisnosti — T12, T17, T27–T29.
  - Dokončano, ko — npm run lint uspe v obeh paketih in npm run format:check v backendu. Ugotovitve so zabeležene brez izključevanja pravil.
  - Zahteve in kriteriji — [F1–F7](spec.md#3-funkcionalne-zahteve).

- [ ] **T31 – Zaženi celotne teste in preveri pokritost** (avtomatizirano)
  - Datoteke — oba `package.json`, testne datoteke (preverjanje).
  - Odvisnosti — T01, T18–T23, T27.
  - Dokončano, ko — npm test in npm run test:coverage uspeta v obeh paketih. Pregled poročil potrdi pokritost novih mej, zavrnitev in napak tokov ali sproži dopolnitev testov.
  - Zahteve in kriteriji — [F1–F7](spec.md#3-funkcionalne-zahteve) · [SK1–SK7](spec.md#5-sprejemni-kriteriji).

- [ ] **T32 – Zgradi backend in frontend** (avtomatizirano)
  - Datoteke — oba `package.json`, `backend/Dockerfile`, `.github/workflows/ci-cd.yml` (referenca).
  - Odvisnosti — T03, T12, T17, T27.
  - Dokončano, ko — npm run build uspe v obeh paketih. Produkcijska odvisnost je združljiva z Node.js 22 in obstoječim postopkom gradnje. Obstoječa usmeritev API-ja in uvedbeni vrstni red sta preverjena iz konfiguracije.
  - Zahteve in kriteriji — [F1–F7](spec.md#3-funkcionalne-zahteve).

- [ ] **T33 – Preglej izpolnitev zahtev in sprejemnih kriterijev**
  - Datoteke — `spec.md`, `plan.md`, `tasks.md`.
  - Odvisnosti — T24–T32.
  - Dokončano, ko — Za vsako zahtevo F1–F7 in kriterij SK1–SK7 je naveden dokaz. Ročni izidi so zabeleženi z okoljem in različico. Blokirana ali neizvedena preverjanja ostanejo odprta.
  - Zahteve in kriteriji — [F1–F7](spec.md#3-funkcionalne-zahteve) · [SK1–SK7](spec.md#5-sprejemni-kriteriji).

- [ ] **T34 – Preglej diff in pripravi osnutek Pull Requesta**
  - Datoteke — `tasks.md`, Git diff (pregled), osnutek opisa Pull Requesta.
  - Odvisnosti — T30–T33.
  - Dokončano, ko — Diff je omejen na funkcionalnost, dokumentacijo in dogovorjeni dopolnitvi skillov. Osnutek izpostavi omejitve, preverjanja in odprte izide. Commit, potiskanje in odpiranje Pull Requesta sledijo dovoljenju uporabnika.
  - Zahteve in kriteriji — [F1–F7](spec.md#3-funkcionalne-zahteve) · [SK1–SK7](spec.md#5-sprejemni-kriteriji).

### Evidenca končnega pregleda

- **T30, T32** — Ponovni lint obeh paketov, backend `format:check`, Prettier za nove frontend strani, pregledovalnik in pripadajoče teste ter obe gradnji so uspeli. Obe gradnji sta dodatno uspeli na Node.js 22.23.5. Frontend nima projektne skripte `format:check`.
- **T31** — Uporabnik je po zadnji prilagoditvi integracijskega testa na namenski bazi uspešno ponovno izvedel celotni backend nabor in zagon s pokritostjo. Uspelo je 16/16 datotek in 171/171 testov. Pokritost je 90,23 % stavkov, 81,79 % vej, 97,29 % funkcij in 91,92 % vrstic. Ponovni frontend zagon s pokritostjo je uspešno izvedel 55/55 testov z 90,23 % pokritosti vrstic. T30 in T31 imata uspešna preverjanja, njuna odvisnost T27 pa ostaja odprta.
- **Združljivost CI/CD** — Integracijski test izvoza je prej sprejel samo lokalni testni cilj. Zdaj v GitHub Actions sprejme tudi namenski cilj PostgreSQL 17 in začasno shrambo iz obstoječega testnega opravila, ob enakem preverjanju dejanske identitete baze. Lokalni pogoj ostaja vezan na namensko bazo na vratih 55432. `archiver` je produkcijska odvisnost, bralnik ZIP in tipi pa so razvojne odvisnosti. Manifest in zaklep se ujemata, različice dotedanjih paketov so ostale iste. Cevovod, Dockerfile in nastavitve namestitve so brez sprememb. Dejanski zagon CI na Linuxu in produkcijski `npm ci` ostajata odprta.
- **T34** — Pregled zajema sledene spremembe in nove neignorirane datoteke. Preverjanje imen in vsebine ni našlo poverilnic ali začasnih artefaktov v predvidenem naboru. Pripravljeni so predlog sporočila commita, naslov in osnutek opisa Pull Requesta. T30–T34 ostajajo odprte zaradi nedokončanih odvisnosti in navedenih preverjanj.

| Zahteve in kriteriji | Dokazi in preostala preverjanja |
| --- | --- |
| F1–F2, SK1–SK2 | Testi obrazca, validacije in izbire na datumskih mejah, integracijski ZIP vseh statusov ter lokalna izbira stranke in obdobja. |
| F3–F4, SK3 | Neodvisno branje ZIP-a in primerjava izvirnih bajtov vseh formatov, enotski testi poimenovanja in kolizij ter potrjena struktura lokalnega ZIP-a. |
| F5, SK4 | Enotski in integracijski testi CSV-ja ter potrjena vsebina pri lokalnem izvozu. Odprta sta celoten preizkus uvoza v Excel 365 in preverjanje zaščite pred formulami v Excelu. |
| F1, SK5 | Testi prijave in vlog na API-ju in odjemalcu, izolacija strank ter ponovna avtorizacija pred prenosom. |
| F6, SK6 | Preverbeni scenariji za prazno obdobje, manjkajoč ali neberljiv izvirnik, prekinjen prenos, čiščenje in možnost ponovitve. Prazno obdobje in manjkajoči izvirniki potrjeni tudi lokalno. |
| F7, SK7 | Avtomatizirani testi zaščitenega predogleda in dejanj za PDF, JPEG in PNG ter potrjen lokalni ogled in tisk preizkušenega računa. Odprt je tisk vseh formatov v Chrome in Edge. |
