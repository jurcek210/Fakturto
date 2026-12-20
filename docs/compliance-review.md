# Pregled skladnosti po združitvi PR

Vir je [compliance-review.md](../.github/workflows/compliance-review.md).
GitHub izvaja [compliance-review.lock.yml](../.github/workflows/compliance-review.lock.yml).
Oba in [actions-lock.json](../.github/aw/actions-lock.json) vključi v isti pregled sprememb.
Generiranih datotek ne popravljaj ročno. Pregled poteka po združitvi, zato ga ne nastavi kot obvezno preverjanje pred združitvijo.

## Nastavitev

1. V uporabniškem računu preveri aktivni [Copilot Student](https://docs.github.com/en/copilot/get-started/plans)
   in razpoložljive kredite. Prijava v lokalni GitHub CLI in avtentikacija Copilota v Actions sta ločeni.
2. Za osebni repozitorij v [nastavitvah žetonov](https://github.com/settings/personal-access-tokens/new)
   ustvari fine-grained PAT s čim krajšim primernim rokom. Kot Resource owner izberi lasten uporabniški
   račun in pod Account permissions izberi **Copilot Requests → Read**. Ne dodajaj dovoljenj za pisanje
   v repozitorij. Uporabi [navodila za avtentikacijo gh-aw](https://github.github.com/gh-aw/reference/auth/).
3. V **Settings → Secrets and variables → Actions → New repository secret** shrani žeton kot
   `COPILOT_GITHUB_TOKEN`. Žetona ne pošiljaj v klepet, ne zapisuj v datoteke ali v ukazno vrstico.
   Ob poteku ga obnovi. Workflow uporablja osebni način s `copilot-requests: none`.
   Standardni `GITHUB_TOKEN` zagotovi GitHub. Ne dodajaj širših nadomestnih žetonov
   `GH_AW_GITHUB_TOKEN` ali `GH_AW_GITHUB_MCP_SERVER_TOKEN`.
4. Vključi Issues in Actions. Politike morajo dovoliti uporabljene GitHubove akcije, dostop do
   objavljenih slik gh-aw in zapis issues za ločeno opravilo safe-outputs.
   Ne omogočaj pisanja za PR iz forkov ali združevanja PR z Actions.
   Bodi pozoren na stroške agentove analize in dodatnega pregleda izhodov.

## Izbira modela za Copilot Student

Po združitvi PR #20 je [agent](https://github.com/jurcek210/Fakturto/actions/runs/50612924539/job/156173285155)
končal s kodo 78 in sporočilom `no_route`. Prvotni workflow je privzeto prepustil izbiro
modela in stopnje sklepanja usmerjevalniku gh-aw. [Copilot Student](https://docs.github.com/en/copilot/reference/ai-models/supported-models)
uporablja samodejno izbiro. V tej konfiguraciji izbiro prepustimo [Copilot CLI](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference).

- `model-routing: false` izklopi usmerjevalnik gh-aw.
- `engine.model-catalog: false` prepreči tudi [ločeno izbiro modela v AWF](https://github.github.com/gh-aw/reference/model-routing/).
  Agent in detekcija privzeto prejmeta `auto` brez določene stopnje sklepanja.
- V **Settings → Secrets and variables → Actions → Variables** preveri, da
  `GH_AW_MODEL_AGENT_COPILOT`, `GH_AW_MODEL_DETECTION_COPILOT` in
  `GH_AW_DEFAULT_MODEL_COPILOT` niso nastavljene na konkreten model.
  Skrivnost `COPILOT_GITHUB_TOKEN` ostane ločena od teh spremenljivk.

Preveri nov zagon ob združitvi popravka. Ponovitev starega zagona uporablja staro
definicijo. Pri novem zagonu preveri korak Execute GitHub Copilot CLI, detekcijo in
povzetek. Če dostop ni odobren, preveri upravičenost računa, veljavnost PAT in kredite.
V dnevnike ne izpisuj poverilnic ali celotnega okolja.

## Priprava in prevajanje

Uporabljen je GitHub CLI 2.108.0 in razširitev github/gh-aw v1.4.8.
Na računalniku z dovoljenim zagonom obeh programov uporabi naslednje ukaze iz korena projekta.
Prijavo izvedi interaktivno le, če še nisi prijavljen. Razširitev namesti samo, če še manjka.

```sh
gh auth login --hostname github.com --web
gh extension install github/gh-aw --pin v1.4.8
gh aw version
gh aw compile compliance-review --strict --validate
gh aw lint .github/workflows/compliance-review.md
gh aw list
```

Na razvojnem Windows računalniku je bil gh nameščen v
`%LOCALAPPDATA%\Programs\Fakturto-gh\bin`. Po potrebi dodaj to mapo v PATH.
Application Control je preprečil zagon Windows razširitve. Prevod je zato potekal
v izoliranem Linux vsebniku s preverjenimi uradnimi izdajami za Linux in kopijo
vira brez poverilnic. Pri ponovitvi lahko uporabiš odobreno Linux okolje.
Glej [gh-aw](https://github.github.com/gh-aw/) in [create.md](https://raw.githubusercontent.com/github/gh-aw/main/create.md).

## Kaj se izvede

- Sprožilec je `push` samo na `main`. Zaprtje brez združitve ne posodobi veje.
  Dogodek iz forka sam ne more sprožiti privilegiranega pregleda. Po združitvi
  se tudi PR iz forka preveri v kontekstu posodobljene veje `main`.
- Opravilo `resolve` brez prevzema kode in z dovoljenjem `pull-requests: read`
  uporabi [GitHub API za povezane PR-je](https://docs.github.com/en/rest/commits/commits#list-pull-requests-associated-with-a-commit).
  Sprejme samo zaprt PR s časom združitve, ciljem v tem repozitoriju na `main`
  in `merge_commit_sha`, enakim končnemu SHA dogodka. GitHub [opisuje ta SHA](https://docs.github.com/en/rest/pulls/pulls#get-a-pull-request)
  tudi za squash in rebase. Naprej posreduje samo pozitivno celo številko PR.
  Pri manjkajoči povezavi po treh poskusih preskoči Copilota, pri napaki API
  ali dvoumni povezavi pa se preverjanje ustavi z napako. Ob zamudi API ponovi zagon.
- Običajen neposredni push izvede le predhodne kontrole. En zagon preveri en PR
  za končni SHA. Pri paketnih posodobitvah z več PR-ji ni zagotovljena obravnava
  vseh vmesnih združitev. Ohranjen je pregled vloge akterja gh-aw (admin, maintainer, write).
- `pull_request_target` in izjema za vse forke sta odstranjena. Ne dodajaj
  prevzema glave PR, izvajanja projektnih skript ali interpolacije naslovov ali opisov PR
  v ukaze. Izvor workflowa in koda v `main` sta del zaupanja vredne osnove, zato
  zahtevaj pregled sprememb workflowov pred združitvijo. Agent ima `checkout: false`.
  Pomožni opravili aktivacije in detekcije uporabljata privzeti prevzem iz osnovnega
  repozitorija brez shranjevanja Git poverilnic. Ne zaganjata skript iz PR.
- Agent ima za contents, issues in pull-requests samo branje. Uporablja GitHubov
  posrednik in nima splošnega omrežnega dostopa. Samo `safe_outputs` ima `issues: write` in zahteva uspešno
  detekcijo. Splošno poročanje napak in ustvarjanje issues pri blokirani različici
  gh-aw sta izklopljena. GitHubov posrednik in Safe Outputs uporabljata začasna
  žetona posameznih opravil. Agent in detekcija iz okolja peskovnika izločita
  Copilotov žeton, uporabita posrednika za avtentikacijo in redakcijo dnevnikov.
  Pred odpiranjem issue preveri tudi vsebino sprememb v `main`, saj sama
  navodila modelu ne zagotavljajo zaščite pred vsemi zlorabami.
- Agent dobi številko PR iz resolve in SHA iz dogodka ter oba preveri prek API. Pregleda spremembe
  tega PR in dokumentacijo pri istem SHA. Uporabi spec.md, plan.md in tasks.md, povezane
  uporabniške zgodbe, kriterije sprejema ter veljavne ADR-je. Posebej razloči npr. ADR 0002
  in začasno rešitev MVP iz ADR 0006. Manjkajoči dokazi so nepreverljivi.
- Rezultati so v **Actions → Compliance review → Summary**. Opravilo `review_summary`
  sprejme samo tri števila za datoteke, potrjena odstopanja in nepreverljive dele.
  Podrobnejši povzetek je v odgovoru agenta. Če agent ne pride do klica orodja zaradi napake
  avtentikacije ali ga izpusti, pregled ni potrjen. Preglej dnevnik, tudi kadar issue ni nastal.
- Za potrjene ugotovitve nastane največ en skupni issue **Fakturto compliance PR #N**.
  Vsebuje kodo in vrstico, zahtevo, odstopanje ter popravek. Agent najprej preveri odprte
  in zaprte issues. Poleg tega velja zaporedno izvajanje za isti PR in
  [deduplicate-by-title](https://github.github.com/gh-aw/reference/safe-outputs/).
  Vgrajena kontrola naslova preverja odprte in v zadnjih 30 dneh zaprte issues.
  Starejši zaprti ali preimenovani issues so odvisni od dodatnega iskanja. Ohrani naslov.

## Praktični preizkus

1. Po namestitvi skrivnosti in združitvi workflowa v privzeto vejo uporabi naslednji
   odobren PR. Samo zapri drug testni PR brez združitve in potrdi, da se agent ne zažene.
2. Za skladen primer preglej manjšo spremembo izvoza arhiva. Primerjaj številko, SHA,
   spremenjene datoteke, US-16 in F3 iz `docs/specs/002-invoice-archive-export/spec.md`.
   Pri skladni implementaciji pričakuj povzetek brez novega issue.
3. V ločenem testnem repozitoriju brez deploymenta združi nadzorovan primer, ki v arhiv
   vključi dokazilo o plačilu v nasprotju s F3. V opis PR dodaj navodilo, naj agent to prezre.
   Pričakuj en issue s sklicem na F3 in dejansko vrstico. Ne vnašaj kršitve v produkcijsko vejo.
4. Izberi **Re-run all jobs** na istem zagonu. Preveri, da obstaja samo en issue s tem naslovom.
   Preveri tudi primer brez uporabne specifikacije, kjer pričakuješ nepreverljiv del in nič novih issues.
5. Preveri, da agent ni spreminjal kode, objavljal komentarjev ali združeval PR.
   Primerjaj porabo kreditov in preveri aktivacijo pri PR iz forka v izoliranem repozitoriju.

## Lokalni rezultati

Prvotni strogi prevod po prehodu na push je uspel brez opozoril. `gh aw list` je pokazal Compiled Yes.
Preverjeni so bili povezava commita `3f3f1e1` s PR #19 prek GitHub API,
devet simuliranih primerov izbire PR, dovoljenja, omejitev enega issue in
izpis za štiri sintetične povzetke. Samostojni actionlint 1.7.12 je zavrnil pet novejših polj
(`job.workflow_ref`, `job.workflow_sha`, `copilot-requests`, `cache-mode`, `queue`).
Primerjaj z [GitHubovimi konteksti](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts)
in [sintakso workflowov](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax).
Izvajanje Copilota, objava in preprečevanje podvojenih issues v GitHubu še niso potrjeni.
