# Neodvisni pregled in popravki

[Agent repair](../../.github/workflows/agent-repair.yml) uporablja samo kodo z main.
Na 15 minut prebere odprte PR-je Pullfroga proti main, ki niso osnutki,
in ponovno uporabi validatePr (avtor, repozitorij, en odprt issue, klasifikacija,
datoteke, oznake). Ročni zagon workflow_dispatch na main privzeto samo simulira
odločitev. V polje pr lahko vpišeš eno številko. Urnik lahko zamuja.

## Pred vklopom

1. Zaščiti main in zahtevaj neodvisen pregled sprememb politike ter workflowov.
   V Settings → Rules → Rulesets dodaj aktiven **tag ruleset** za
   oba vzorca `agent-repair/*/*` in `agent-repair/used/*/*`. Preveri
   ujemanje obeh poti, npr. `agent-repair/28/1`
   in `agent-repair/used/28/1`. Vključi **Restrict updates** in
   **Restrict deletions** brez izjem za agenta in Actions. Ustvarjanje mora
   ostati dovoljeno krmilniku. Če omejuješ tudi ustvarjanje, uporabi ločen
   ruleset z dovoljenjem samo za zaupanja vrednega ustvarjalca. Preveri, ali
   ga tvoj račun omogoča. Dovoljenje za obhod skupnega ruleseta bi dovolilo
   tudi spremembe in brisanje. Če zaščite ne moreš zagotoviti, pusti avtomatizacijo
   izključeno. To so ročne nastavitve, ki jih krmilnik ne uveljavlja.
   Preveri tudi oznaki Issues `needs-human` in `agent:paused`.
2. V Pullfrog pusti vključena neodvisni pregled tudi za njegove lastne PR-je in
   ponovni pregled ob novih commitih ter preverjanji pullfrog in pullfrog-approval.
   Izklopi Address reviews, Fix CI failures in Auto-merge. Omeji push na delovne
   veje. Povezavo modela uredi v Pullfrog, brez produkcijskih skrivnosti.
3. Po vključitvi workflowa v main najprej izberi Run workflow z dry_run.
   Preveri rezultate in dovoljenja. Šele nato za namenski preizkus na ločenem
   PR nastavi Actions repository variable `AGENT_AUTOMATION_ENABLED=true`.
   Manjkajoča spremenljivka izklopi zapisovanje in agenta. Simulacija prikaže
   odločitev ob predpostavki vklopa. Tudi samodejni urnik vključuje vse
   ustrezne PR-je. Pred vklopom označi izvzete z agent:paused.
4. Preizkusi eno znano kršitev, en tag, en commit na obstoječi veji in nova
   preverjanja CI ter neodvisni pregled. Po neuspešnem drugem popravku preveri
   needs-human. Pri izklopu nastavi spremenljivko na false, za posamezen PR
   dodaj agent:paused na PR ali issue. Že začeto izvajanje prekliči tudi v
   Actions/Pullfrog. Med zadnjim branjem in pushom ni atomske zapore PR-ja.

## Odločitev

- review.mjs preveri App ID 1768019, head SHA in neposredno povezavo preverjanja
  pullfrog-approval do uspešnega workflow_dispatch na main v pullfrog.yml.
  Actor in triggering_actor morata biti pullfrog[bot] (226033991). Naslov izvajanja
  mora ustrezati opaženemu Review #N ali Review new commits on #N z identifikatorjem.
  To loči vlogo od omembe, implementacije in krmilnika. Oblika naslova ni stabilna
  pogodba API. Sprememba pomeni čakanje. Ista aplikacija ne dokazuje ločene
  fizične identitete ali drugega modela. Sam komentar ali uspešen pullfrog ne zadošča.
- Zadnja odločilna človeška odobritev mora biti za aktualni commit, od drugega
  uporabnika s pravico pisanja. Nov SHA, umik, nerešene niti ali zahteva po
  spremembah preprečijo ustrezno potrditev. Nad 100 niti pregled varno odpove.
  reviewPassed je podatek v dnevniku za prihodnjo odločitev, ni obvezni status
  PR-ja in nikoli ne sproži združitve.
- CI preverja izvor izvajanja, PR in SHA za lint, build, test, e2e, megalinter,
  agent-policy-tests in agent-policy. Neuspešna politika, manjkajoč rezultat,
  preklic ali neznan izvor ne dovolijo popravljanja. Počaka na dokončan CI
  in neodvisno odločitev. Napake in negativni pregled združi v en poziv.
  Občutljivih sprememb in človeških zahtev za spremembe ne popravlja samodejno.
- Preview samo bere. Job reserve v koraku claim ponovno preveri povezani issue,
  SHA in zaščito main. Anotirana Git oznaka `agent-repair/<PR>/<1 ali 2>`
  kaže na commit pred posegom. Sporočilo JSON vsebuje `number` (PR), `issue`,
  `sha`, `runId` in `slot`. Manjkajoči ali stari nepopolni zapisi ustavijo postopek.
  PR #27 ima prvo mesto trajno vpisano kot ročni popravek fc2d6cc v repair.mjs.
- Zadnji korak joba reserve (consume, ukaz `launch`) ponovno prebere PR,
  primerja vse vrednosti in z enim [POST git/refs](https://docs.github.com/en/rest/git/refs#create-a-reference)
  ustvari `agent-repair/used/<PR>/<mesto>`. Ta referenca kaže na isti objekt
  anotirane oznake, zato je poraba vezana na celoten zapis. Samo uspešno
  ustvarjanje vrne cilj za matriko repair. Konflikt ali nejasen odziv ustavi
  zagon. Krmilnik referenc nikoli ne prepisuje ali briše. Če se zagon ponesreči
  ali je preklican, poskus ostane porabljen.
- Matrika ne sprejme podvojenih PR-jev. Vsak cilj ima le en korak Pullfrog
  v prvem poskusu izvajanja. Tik pred njim bralni ukaz `verify` ponovno preveri
  aktualno stanje in dokaz porabe za isto izvajanje. Ne ustvarja novih ciljev.
  Med porabo in pozivom lahko pride do čakanja na runner. Zagotovljen je največ
  en izdan cilj na rezervacijo, ni pa zagotovljena uspešna izvedba agenta.
- Concurrency serializira izvajanja. Pred pozivom se še enkrat preverijo lastnik
  rezervacije, SHA, politika in signali. Ponovitve izvajanja nimajo dostopa
  do novega poziva. Rezervacija šteje tudi po prekinitvi. Brez novega SHA ni
  novega poskusa. Po prvem zastoju je potreben ročni pregled. Drugi poskus brez
  napredka ali s potrjenim neuspehom dobi needs-human ob naslednjem pregledu.
  Če podatki izvajanja niso več dostopni, branje odpove in zahteva skrbnika.
  Napaka pri obdelavi paketa PR-jev lahko ustavi celoten cikel.
- Samo repair ima OIDC za [uradno akcijo](https://pullfrog.com/docs/custom-workflows).
  Prevzame kodo main, ne poganja testov PR-ja in ne prenaša njegovih artefaktov.
  Shell je izključen. Push restricted omeji vrsto vej, ne ene konkretne veje.
  Akcija nima dokumentiranega vhoda za ciljno vejo. Izbira obstoječega PR-ja je
  navodilo v pozivu, zato je treba dejanski dostop, podpis in push preveriti
  na GitHubu. CI sproži nov push aplikacije, [ponovni pregled](https://pullfrog.com/docs/pr-reviews)
  pa Pullfrog. Neposredne omembe, gumbi in drugi zunanji zagoni zaobidejo števec
  in stikala. Ne uporabljaj jih vzporedno s krmilnikom.

## Lokalno iz korena (PowerShell)

```powershell
node --test tools/agent-workflow/*.test.mjs
python tools/agent-workflow/test_workflows.py
actionlint .github/workflows/agent-repair.yml
$env:GITHUB_REPOSITORY = 'jurcek210/Fakturto'
$env:PR = '27'
node tools/agent-workflow/repair-cli.mjs preview
```

Za simulacijo potrebuješ prijavljen gh z bralnim dostopom. Python testi uporabljajo PyYAML.
