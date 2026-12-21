# PR #14 – Izvoz arhiva stranke in tiskanje računov

Pregled s [skillom compliance-review](../../.agents/skills/compliance-review/SKILL.md) je zajel
[PR #14](https://github.com/jurcek210/Fakturto/pull/14), združen v main 4. 12. 2026 ob 15.00.44 UTC.
Vse poti in vrstice spodaj veljajo za [drevo ob združitvi](https://github.com/jurcek210/Fakturto/tree/26d502a270424d538c51192a90c052543f67833b).

## Dokaz obsega

GitHub REST je potrdil združitev in 28 spremenjenih datotek. Starša commita
`26d502a270424d538c51192a90c052543f67833b` sta baza `c8c199d` in vrh PR-ja `5bb82dd`.
Pregledal sem seznam vseh sprememb in podrobno sledil izvozu, dostopu in tiskanju.
Za ponovitev primerjave uporabi

```sh
git show -s --format=%P 26d502a
git diff --stat c8c199d 26d502a
git diff c8c199d...5bb82dd | git patch-id --stable
git diff c8c199d 26d502a | git patch-id --stable
git diff --exit-code 5bb82dd 26d502a
```

Oba popravka imata ID `92ab7c948a3f6a2f1678cb5e08cb4816fa1f8c13`. Zadnja primerjava je prazna.
Gre za statični pregled. Teste v zgodovinskem PR-ju sem prebral, izvajanje na današnji veji je ločeno preverjanje.

## Sledljivost zahtev

[US-16](https://github.com/jurcek210/Fakturto/blob/26d502a/docs/05-uporabniske-zgodbe.md#L238-L251)
zahteva prenos računov za dodeljeno stranko in obdobje. Številke v tabeli sledijo
[specifikaciji 002, §5](https://github.com/jurcek210/Fakturto/blob/26d502a/docs/specs/002-invoice-archive-export/spec.md#L32-L40).
Poti BE in FE pomenijo `backend/src/` in `frontend/src/`.

| Kriterij | Presoja | Dokazi ob združitvi |
| --- | --- | --- |
| 1 · F1, F2, obdobje | Skladen | FE `pages/InvoiceArchivePage.tsx:143–167` pošlje izbor. BE `invoiceArchive.ts:158–169` omeji stranko in uporabi vključujoči meji brez filtra statusa. `backend/prisma/schema.prisma:132` hrani datum brez časa. BE `routes/invoiceArchive.test.ts:171–235` zajame manjkajoč datum, meji in statuse. |
| 2 · F2, napačni datumi | Skladen | BE `invoiceArchive.ts:30–36` preveri oba koledarska datuma in vrstni red, `routes/invoiceArchive.ts:25–32` zavrne neveljaven izbor pred pripravo. Enodnevni primer je v `invoiceArchive.test.ts:84`. |
| 3 · F3, F4, ZIP | Skladen | BE `invoiceArchive.ts:107–141,197–204,231–249,290–304,363–366` izbere samo ORIGINAL pripadajočih računov, razreši trke imen, bere izvirne bajte in doda racuni.csv v koren. Preizkusi imen so v `invoiceArchive.test.ts:101–129`. |
| 4 · F5, Excel | Nepreverljiv v ciljnem odjemalcu | BE `invoiceArchiveCsv.ts:13–42` kodira devet polj, podvoji narekovaje in doda zaščitno predpono. `routes/invoiceArchive.test.ts:235–237` preveri število stolpcev. Manjka potrditev v Excelu 365 po načrtu §6. |
| 5 · F1, dostop | Skladen | BE `routes/clients.ts:13–21` zahteva računovodjo in prepreči predpomnjenje. `invoiceArchive.ts:79–94,153–165` preveri aktivnost in dodelitev. `routes/invoiceArchive.test.ts:120–170` pokrije neprijavljenega, druge vloge in nedodeljene stranke. |
| 6 · F6, prazen ali nepopoln izvoz | Skladen po vedenju | BE `routes/invoiceArchive.ts:47–56` vrne 204 ob praznem izboru. FE `pages/InvoiceArchivePage.tsx:11,73–76,167–180` prikaže zahtevano sporočilo z zaključno piko in preveri dolžino pred shranjevanjem. BE `routes/invoiceArchive.test.ts:243–253` zahteva napako ob manjkajočem izvirniku. |
| 7 · F7, tisk | Nepreverljiv v ciljnih brskalnikih | BE `routes/invoices.ts:203–222` zaščiti prenos. FE `components/DocumentViewer.tsx:55–67,101–109` odpre PDF v zavihku in za slike sproži tiskanje. Načrt v vrstici 64 predvideva ročno izbiro tiskalnika za PDF. Manjka dokaz o vseh straneh in razmerju stranic. |

## Arhitektura in odprta preverjanja

[Sprejeti ADR 0006](../adr/0006-lokalni-disk-za-mvp.md) za MVP dovoljuje lokalni disk in ohranja
[ADR 0002](../adr/0002-datoteke-v-objektni-shrambi.md) kot cilj. Branje izvirnikov je skladno.
`backend/src/invoiceArchive.ts:14,290` uporabi skupni modul in shranjeni ključ. Začasni ZIP se pripravi ločeno in ima čiščenje v vrsticah 399–412.

[Načrt](../specs/002-invoice-archive-export/plan.md) in [naloge T24–T26](https://github.com/jurcek210/Fakturto/blob/26d502a/docs/specs/002-invoice-archive-export/tasks.md#L179-L212)
puščajo tri odprta vprašanja. Ali Excel 365 pravilno prikaže znake, stolpce in vrednosti brez izvedbe formul?
Ali Chrome in Edge pravilno natisneta vse tri formate? Ali prenos prek Vercela in Renderja izpolni omejitve iz §4 tudi ob prekinitvi?
Za zadnjo točko so v kodi omejitve in čiščenje, manjka meritev v gostovanem okolju. Za potrditev zabeleži različice odjemalcev, rezultate tiskanja in meritev prenosa.

**Povzetek.** Pet od sedmih sprejemnih kriterijev je statično skladnih. Potrjenih neskladij je 0.
Nepreverljive so tri točke, od tega dva sprejemna kriterija in ena nefunkcionalna zahteva.
Odprte naloge same ne dokazujejo napake v implementaciji.
