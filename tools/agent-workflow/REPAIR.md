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
   Manjkajoča spremenljivka izklopi popravke in združevanje. Simulacija prikaže
   odločitev ob predpostavki vklopa. Tudi samodejni urnik vključuje vse
   ustrezne PR-je. Pred vklopom označi izvzete z agent:paused.
4. Preizkusi eno znano kršitev, en tag, en commit na obstoječi veji in nova
   preverjanja CI ter neodvisni pregled. Po neuspešnem drugem popravku preveri
   needs-human. Pri izklopu nastavi spremenljivko na false, za posamezen PR
   dodaj agent:paused na PR ali issue. Že začeto izvajanje prekliči tudi v
   Actions/Pullfrog. Med zadnjim branjem in pushom ni atomske zapore PR-ja.

## Odločitev

- `review.mjs` poveže najnovejša preverjanja `pullfrog` in `pullfrog-approval`
  aplikacije 1768019 z istim PR-jem, aktualnim SHA, skupino preverjanj in istim
  izvajanjem. Skupina mora obstajati že pred začetkom preverjanja. Prekrivajoča
  se izvajanja so dvoumna. Zahtevan je uspešen prvi poskus `workflow_dispatch`
  na main v `pullfrog.yml` (ID 462826624) v tem repozitoriju. Izvajanje ne sme
  pripadati evidenci popravkov. Actor, triggering_actor in avtor pregleda
  morajo biti `pullfrog[bot]` (226033991).
- V časovnem oknu izvajanja mora obstajati natanko en ustrezen GitHub Review
  za isti PR in commit. Ne uporabljamo vsebine komentarja ali dnevnika.
  Samodejna naslova `Review #N` in `Review new commits on #N` z identifikatorjem
  dopuščata pozitivno ali negativno odločitev. Pri `Respond to mention on #N`
  je ob vseh dokazih dopustna samo negativna odločitev za popravek.
  Uspešen approval pri omembi ostane `unverified`. Omemba nikoli ne omogoči
  `reviewPassed` ali združitve. Povezava je ocena na podlagi podatkov GitHuba,
  saj Review nima lastnega run ID-ja in ne dokazuje odsotnosti pravic pisanja.
  Če ni ustreznega pregleda, tudi prenesena odobritev prejšnjega SHA ne zadošča.
- Zadnja odločilna človeška odobritev mora biti za aktualni commit, od drugega
  uporabnika s pravico pisanja. Nov SHA, umik, nerešene niti ali zahteva po
  spremembah preprečijo ustrezno potrditev. Nad 100 niti pregled varno odpove.
  `reviewPassed` je skupaj s CI in klasifikacijo pogoj za samodejno združitev.
  Pri ročni združitvi GitHub preveri odobritev za poti iz [CODEOWNERS](../../.github/CODEOWNERS).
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
- Potrjena neustreznost posameznega PR-ja (npr. nič ali več povezanih
  issuejev, zaprt issue, napačna velikost ali podvojen implementacijski PR)
  se v dnevniku izpiše kot `decision: blocked` z razlogom. Pregled nadaljuje
  z naslednjim PR-jem. Blokirani PR ne dobi cilja ali signala za Pullfrog.
  Uspešen preview pomeni, da je bil pregled izveden, ne da so vsi PR-ji ustrezni.
  Napake API-ja, nepopolne strani, tuji repozitoriji, neskladje identitet,
  sprememba povezave med branji in napake rezervacij povzročijo neuspeh.
  Ob napaki se delni seznam ciljev ne objavi. Že zapisanih rezervacij ne brišemo.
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
$env:PR = ''
node tools/agent-workflow/repair-cli.mjs preview
```

Za simulacijo potrebuješ prijavljen gh z bralnim dostopom. Python testi uporabljajo PyYAML.

## Načrt nadzorovanega preizkusa enega dejanskega popravka

1. Po vključitvi popravka v main naj skrbnik preveri aktivno zaščito obeh
   vzorcev Git oznak, pravice Actions in obstoj oznak Issues. Če zaščite ni,
   ostani pri simulaciji. V Pullfrogu pusti neposredne popravke in združevanje
   izključene. Dogovori se za testno okno brez drugih agentnih implementacij.
2. Pripravi namenski Task velikosti small z enim merljivim kriterijem, npr.
   oblikovanje sintetičnega zneska nič v samostojni funkciji za prikaz.
   Pullfrog naj prek Mentions odpre en PR proti main s povezavo Closes
   in testom Vitest. Uporabi samo neobčutljive poti in sintetične podatke.
   PR naj ne bo osnutek. Ne spreminjaj PR #24 ali #27.
3. Na testni veji po odobritvi pripravi eno nadzorovano odstopanje v novi
   funkciji, ki ga zazna njen test. Testa in pragov ne spreminjaj. Počakaj na
   zaključen CI, uspešen agent-policy ter neodvisni pullfrog-approval z
   dokončno odločitvijo za isti SHA. Brez pregleda pričakuj waiting in se ustavi.
4. Najprej izvedi dry-run za številko testnega PR-ja, nato še za vse.
   Pričakuj samo en cilj reserve in nič preteklih poskusov. Globalno stikalo
   omogoča tudi urnik. Pred vklopom izoliraj vse druge agentne PR-je z
   agent:paused ob dovoljenju njihovih skrbnikov ali počakaj, da niso več
   odprti. Če izolacija ni možna, preizkusa ne nadaljuj.
5. Šele z ločeno odobritvijo začasno omogoči stikalo. Na main ročno izberi
   številko testnega PR-ja in izklopi dry_run. Spremljaj tudi morebitno
   izvajanje urnika. Ko Pullfrog začne prvi popravek, izklopi stikalo,
   da naslednji cikel ne začne drugega. Ob nepričakovani aktivnosti takoj
   prekliči izvajanja v Actions in Pullfrog.
6. Preveri natanko eno rezervacijo in eno porabo za isto oznako, en zagon,
   podpisan commit na prvotni veji, nespremenjen test, uspešen CI in nov
   neodvisni pregled novega SHA. Ponovi samo dry-run in pričakuj en porabljen
   poskus ter no-fix po uspehu. Shrani ID izvajanja, oba SHA in rezultate.
   Potrdi izklop stikala. Testnega PR-ja ne združi in ne briši evidence.
