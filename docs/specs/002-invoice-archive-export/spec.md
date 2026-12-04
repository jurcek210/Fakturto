# 002 – Izvoz arhiva stranke

**Status** — Specifikacija pred implementacijo.

## 1. Namen funkcionalnosti

Računovodja želi prenesti izvirnike računov ene stranke in pripadajoče podatke za izbrano obdobje, da lahko hrani lokalno kopijo ali podatke posreduje v program za knjiženje. Kot uporabnik z dovoljenjem za ogled dokumenta želim natisniti posamezni izvirnik prek brskalnika. [US-16](../../05-uporabniske-zgodbe.md#us-16--izvoz-arhiva-stranke) · [Funkcionalnosti in obseg](../../02-funkcionalnosti-in-obseg.md)

## 2. Trenutno stanje aplikacije

Seznam računov je straniščen in podpira filtre po stranki, statusu in iskalnem nizu. Datumski filter in izvoz ZIP še nista na voljo. Zaledje omejuje vpogled računovodje na dodeljene stranke, uporabnika stranke na njegova članstva, administratorju pa omogoča vpogled v vse stranke. [Računi](../../../backend/src/routes/invoices.ts) · [Stranke](../../../backend/src/routes/clients.ts) · [Pravila dostopa](../../../backend/src/access.ts)

Izvirniki in dokazila o plačilu so ločeni dokumenti. Datoteke so na lokalnem disku pod ključem `clients/<slug>/<leto>/<mesec>/<id>.<končnica>`. Mesec v ključu temelji na času shranjevanja. Zaščiteni datotečni API preveri dostop do računa in pripadnost dokumenta. Pregledovalnik prikaže PDF ali sliko, aplikacija pa še nima namenskega dejanja za tiskanje. [ADR 0006](../../adr/0006-lokalni-disk-za-mvp.md) · [Shramba](../../../backend/src/storage.ts) · [Pregledovalnik dokumentov](../../../frontend/src/components/DocumentViewer.tsx)

## 3. Funkcionalne zahteve

- **F1** Prijavljeni računovodja izbere natanko eno aktivno stranko, ki mu je dodeljena, ter vnese začetni in končni datum. Zaledje ob zahtevi preveri vlogo, dodelitev in aktivnost stranke.
- **F2** Oba datuma sta obvezna veljavna koledarska datuma v obliki `YYYY-MM-DD`. Začetni datum je lahko enak končnemu ali pred njim. Sistem izbere račune po datumu izdaje z vključnima mejama, ne glede na njihov status. Račune brez datuma izdaje izloči.
- **F3** ZIP vsebuje izvirne dokumente PDF, JPEG in PNG. Dokumente razvrsti v mape `leto/mesec` po datumu izdaje računa, na primer `2026/03/`. Dokazil o plačilu ne vključi.
- **F4** Osnovno ime dokumenta sledi vzorcu `<datum izdaje>_<izdajatelj>_<številka računa>.<končnica>`. Sistem manjkajoče dele nadomesti z opisnimi vrednostmi in poskrbi, da imajo dokumenti po čiščenju imen različne poti. Pri koliziji doda stabilno razlikovalno pripono pred končnico.
- **F5** V korenu ZIP-a je `racuni.csv` z glavo in eno vrstico na račun. Stolpci si sledijo v vrstnem redu iz US-16 — izdajatelj, številka računa, datum izdaje, rok plačila, znesek, IBAN, sklic, status, datum plačila. Datoteka je kodirana v UTF-8, ohrani slovenske znake in je primerna za neposredno odpiranje v ciljnem Excelu.
- **F6** Če ustreznih računov ni, aplikacija prikaže »V izbranem obdobju ni računov« in ne pripravi ZIP-a. Če za izbrani račun manjka zapis izvirnika ali njegove datoteke ni mogoče prebrati, aplikacija jasno sporoči, da izvoza ni mogoče dokončati. Nepopoln arhiv se ne prikaže kot uspešen rezultat.
- **F7** Uporabnik z dovoljenjem za ogled posameznega izvirnika lahko sproži tiskanje PDF-ja, JPEG-a ali PNG-ja prek brskalnikovega pogovornega okna za tiskanje. Veljajo obstoječa pravila dostopa do dokumenta tudi za vloge, ki nimajo pravice do izvoza ZIP.

## 4. Nefunkcionalne zahteve

- Vmesnik je v slovenščini. Izbira stranke, datuma in dejanja imajo dostopne oznake ter so uporabni s tipkovnico. Uporabnik vidi stanje priprave in razumljiv izid zahtevka.
- Priprava in prenos večjega arhiva omejita porabo pomnilnika in drugih virov. Ob prekinitvi povezave se sprostijo viri zahtevka. Če velikost ali obseg preseže dogovorjeno omejitev, aplikacija prikaže jasno sporočilo.
- Izvoz in tiskanje ne spremenita podatkov računov ali shranjenih izvirnikov. Tiskanje ohrani vse strani PDF-ja in razmerje stranic slike.
- Preverjanje z Vitestom in Supertestom zajame izbiro podatkov, dostop, vsebino ZIP-a, CSV in napake shrambe. Integracijski testi uporabljajo namensko lokalno testno bazo. Tiskanje vseh treh formatov in odpiranje CSV-ja se preverita v ciljnih odjemalcih.

## 5. Sprejemni kriteriji

1. Računovodja za dodeljeno aktivno stranko uspešno izvozi obdobje, ki zajema več mesecev. Računi na obeh mejah in računi vseh statusov znotraj obdobja so vključeni. Račun zunaj obdobja in račun brez datuma izdaje sta izključena. Deluje tudi enodnevno obdobje.
2. Manjkajoč datum, neveljaven koledarski datum ali začetni datum po končnem sproži jasno napako in ZIP se ne pripravi.
3. ZIP vsebuje izvirne bajte dokumentov PDF, JPEG in PNG pod mapami meseca izdaje ter CSV v korenu. Dokazila o plačilu so izključena. Ob podvojenih ali očiščenih imenih sta oba dokumenta v arhivu in vsak ima enolično, varno pot.
4. Excel pravilno prikaže slovenske znake in devet stolpcev v dogovorjenem vrstnem redu. Vsak izvoženi račun ima eno vrstico. Ločila, narekovaji in prelomi vrstic v vrednostih ohranijo razporeditev stolpcev in vrstic. Vrednosti iz računov se ne izvedejo kot formule.
5. Neprijavljeni uporabnik, uporabnik brez vloge računovodje ter računovodja za nedodeljeno ali neaktivno stranko ne morejo pridobiti ZIP-a ali CSV-ja. Enaka omejitev velja pri neposredni zahtevi z znanim identifikatorjem stranke.
6. Ob praznem obdobju aplikacija prikaže zahtevano sporočilo brez prenosa. Ob manjkajočem ali neberljivem izvirniku prikaže napako brez uspešnega prenosa delnega arhiva.
7. Uporabnik z dovoljenjem za ogled lahko odpre tiskanje posameznega PDF-ja, JPEG-a in PNG-ja. Nepooblaščeni uporabnik tudi pri neposredni zahtevi ne dobi dokumenta za tiskanje.

## 6. Robni primeri

- Prestopni dan je veljaven samo v prestopnem letu. Primerjava uporablja koledarski datum izdaje, zato časovni pas ne spremeni izbire ali mape, tudi na prehodu med mesecema oziroma letoma.
- Prazen izdajatelj ali številka računa dobi nadomestno vrednost v imenu dokumenta. Manjkajoči podatki v CSV-ju ostanejo prazni. Kolizije vključujejo tudi imena, ki se po čiščenju, krajšanju ali primerjavi brez razlikovanja velikosti črk izenačijo.
- Če so v obdobju samo računi brez datuma izdaje oziroma ni nobenega ustreznega računa, se uporabi sporočilo za prazen rezultat. Če izbrani račun nima izvirnika, se uporabi napaka izvoza.
- Prekinjen prenos sprosti sredstva in uporabniku omogoči ponovni poskus. Če napaka nastane po začetku prenosa, se nedokončan prenos obravnava kot neuspešen.

## 7. Varnostne zahteve

- Zaledje uveljavi prijavo, vlogo in dodelitev pri izvozu ter preveri pripadnost vsakega dokumenta izbranim računom. Sam identifikator stranke, računa ali dokumenta ne daje dostopa. Zavrnjene zahteve ne razkrijejo podatkov druge stranke.
- Poti v ZIP-u so relativne in sestavljene iz nadzorovanih map ter očiščenih imen. Izločijo se ločila poti, nadzorni znaki in segmenti, ki bi pri razširjanju preusmerili zapis iz ciljne mape. Imena so uporabna tudi v Windows. Datoteke se berejo s shranjenimi ključi dokumentov prek obstoječega modula shrambe.
- Pri CSV-ju se uporabniške vrednosti pravilno citirajo in nevtralizirajo, kadar jih Excel lahko razume kot formule (na primer zaradi začetnih znakov `=`, `+`, `-` ali `@` oziroma začetnih presledkov ali nadzornih znakov pred njimi). Citiranje samo po sebi ne šteje kot zaščita.
- ZIP, CSV in dokumenti za tiskanje potujejo po zaščitenih poteh in se ne shranjujejo v skupne predpomnilnike. Dnevniki in odgovori z napakami ne razkrivajo vsebine dokumentov, internih poti shrambe ali poverilnic.

## 8. Omejitve in obseg funkcionalnosti

Obseg zajema ZIP ene aktivne stranke z izvirniki in CSV-jem ter tiskanje posameznega izvirnika. Hierarhični prikaz arhiva US-13, izvoz več strank v isti zahtevi, dokazila o plačilu in množično tiskanje so zunaj obsega. Uporabita se obstoječi podatkovni model in shramba brez sprememb sheme ali migracij.

Za tehnični načrt ostajajo odprti ciljna različica in krajevne nastavitve Excela, podrobnosti zapisa CSV-ja (ločilo, oznaka BOM ter prikaz številk računov z vodilnimi ničlami), pričakovane velikosti izvozov in omejitve ter ciljni brskalniki za tiskanje.
