# Pravila razvoja s Pullfrog

[Neodvisni pregled, krmilnik popravkov in varni preizkus](REPAIR.md)

[Projektna navodila](../../AGENTS.md#10-avtomatiziran-razvoj-s-pullfrog) veljajo tudi pri delu na ločeni veji za posamezen issue. Klasifikacija in simulirani testi delujejo lokalno brez dostopa do GitHuba ali dodatnih paketov. Za preverjanje dejanskega PR-ja potrebuješ GitHub CLI in omrežje.

| Tip | size:small | size:large |
| --- | --- | --- |
| Bug | Reprodukcija, regresijski test in omejen popravek | Pred popravkom še načrt in strategija preverjanja |
| Task | Omejena sprememba in relevantno preverjanje | Pred spremembo načrt in strategija preverjanja |
| Feature | Jedrnati spec.md, plan.md in tasks.md | Podrobnejši enaki dokumenti z vplivi, odvisnostmi in tveganji |

Obe velikosti Feature zahtevata vse tri dokumente v `docs/specs/<številka>-<ime>/` pred implementacijo.

## Vhod in odločitev

`classifyIssue(issue, ownerType, typesAvailable)` v [policy.mjs](policy.mjs) določi tip, velikost, način načrtovanja in oznaki za ustavitev. Pri neveljavnem vhodu vrže TypeError. Tip in velikost izvirata iz povezanega issueja. Oznake so nizi ali objekti z imenom v polju name.

Prednost ima `issue.type.name` (Bug, Task, Feature). Le pri osebnem lastniku User, izrecnem `type: null` in potrjenem `typesAvailable: false` je dovolj ena oznaka type:bug, type:task ali type:feature. Organization zahteva izvorni tip. Nasprotja in več oznak iste kategorije se zavrnejo.

```js
import { evaluatePolicy } from "./policy.mjs";

const result = evaluatePolicy({
  ownerType: "User",
  issue: { type: { name: "Bug" }, labels: ["size:small"] },
  prLabels: [],
  changedFiles: 1,
  files: [{ status: "modified", filename: "frontend/src/index.css" }],
});
```

`evaluatePolicy` zahteva popolni zbirki oznak issueja in PR-ja ter vse strani datotek istega SHA. `changedFiles` prenesi iz neodvisnega polja PR `changed_files`. Ne izpeljuj ga iz dolžine prejetega seznama. Manjkajoči, prazni ali podvojeni rezultati datotek in neznani statusi blokirajo odločitev (`valid: false`, `autoMergeEligible: false`). Ustavi tudi ob napaki pridobivanja podatkov.

- `agent:paused` na issueju ali PR-ju ustavi avtomatizacijo. Sam premor ne spremeni zahteve po potrditvi.
- Feature, velika naloga, občutljiva pot ali oznaki `needs-human` oziroma `sensitive` zahtevajo človeško potrditev zadnjega SHA.
- `autoMergeEligible: true` pomeni samo kandidata po klasifikaciji. Zaporedje dokumentacije preverja ločeni agent-policy. Skupno omejitev dveh popravkov, dejanske odobritve in uspeh CI bo moral preveriti krmilnik. Ta faza ne izvaja teh operacij.

## Občutljive poti

Enotni seznam je v [sensitive-paths.mjs](sensitive-paths.mjs). Zajema GitHub, Codex, skille, MCP, politiko in varnostna orodja, zaledne usmerjevalnike in middleware, dostop, registracijo, shrambo, zaščitene React poti, Prisma, konfiguracije skrivnosti, deployment in odvisnosti. Vsi zaledni usmerjevalniki so vključeni, ker vsebujejo tudi preverjanje dostopa.

Pregled upošteva dodajanje, spremembo in izbris. Pri preimenovanju in kopiranju zahteva tudi `previous_filename`. Uporabljaj Git poti relativno na koren repozitorija. Pravila po poteh ne zaznajo občutljive logike v poljubni drugi datoteki. Prihodnji krmilnik mora uporabiti zaupanja vredno različico politike iz zaščitene veje.

## Začetna nastavitev repozitorija

Pred prvo nalogo naj skrbnik v **Settings → General → Features** preveri,
da je možnost **Issues** vključena. Preveri tudi, da lahko uporabnik izbere
tip Bug, Task ali Feature in dodeli oznake. Predloge so na voljo po vključitvi
v privzeto vejo. Predloge same ne ustvarijo oznak.

V PowerShellu z avtenticiranim GitHub CLI najprej preveri stanje. Za ustvarjanje
oznak potrebuješ pravico za njihovo urejanje. Zanka ustvari samo manjkajoče
oznake in ohrani že nastavljene barve ter opise.

```powershell
$repo = 'jurcek210/Fakturto'
$enabled = gh api "repos/$repo" --jq .has_issues
if ($LASTEXITCODE -ne 0 -or $enabled -ne 'true') { throw 'Preveri dostop in omogoči Issues.' }
$existing = gh api "repos/$repo/labels?per_page=100" --paginate --jq '.[].name'
if ($LASTEXITCODE -ne 0) { throw 'Branje oznak ni uspelo.' }
$required = @{
  'size:small' = '2DA44E'
  'size:large' = 'FBCA04'
  'agent:paused' = '6E7781'
  'needs-human' = 'B60205'
  'sensitive' = 'D93F0B'
}
foreach ($label in $required.Keys) {
  if ($existing -notcontains $label) {
    gh label create $label --repo $repo --color $required[$label]
    if ($LASTEXITCODE -ne 0) { throw "Ustvarjanje oznake $label ni uspelo." }
  }
}
```

Le za osebni repozitorij brez omogočenih tipov pred zanko dodaj še
`$required['type:bug'] = 'D73A4A'`, `$required['type:task'] = '0075CA'` in
`$required['type:feature'] = '8957E5'`. Fakturto ima omogočene vse tri tipe.

## Od issueja do PR-ja

1. V Issues izberi predlogo Bug, Task ali Feature in izpolni obseg ter kriterije sprejema. Preveri dodeljeni tip. GitHub GraphQL je za osebni repozitorij jurcek210/Fakturto vrnil tri omogočene tipe. Prazno polje pri posameznem issueju zato zahteva izbiro tipa.
2. Dodaj eno oznako velikosti. Obrazec velikosti ne izbira sam. Preveri, da za issue še ni aktivnega PR-ja in da avtomatizacija ni ustavljena.
3. Po odobritvi dela v komentarju **issueja** uporabi obstoječi Pullfrog Mentions. Primer pooblastila prilagodi dejanski nalogi in številki.

   > @pullfrog Implementiraj issue #31 po AGENTS.md. Najprej preveri tip, velikost in zahteve za načrtovanje. Če manjkajo podatki, ustavi delo. Dovolim commite in push samo na delovno vejo agent/31 ter odprtje enega PR-ja proti main. V opis dodaj Closes #31. Ne spreminjaj zaščitenih datotek in ne združuj PR-ja.

4. Preveri rezultat in uporabi lokalni validator. Obstoječa omemba je edini predvideni sprožilec implementacije. Navodilo agentu ne zagotavlja izvedbe, preprečitve drugega zagona ali varnostne zaščite. Workflow agent-policy preveri PR. Zaščita veje še ne zahteva njegovega rezultata.

### Obvezne in nadomestne oznake

| Oznake | Pomen |
| --- | --- |
| `size:small`, `size:large` | Natanko ena na issueju |
| `type:bug`, `type:task`, `type:feature` | Rezerva samo za osebni repozitorij brez omogočenih tipov |
| `needs-human` | Zahteva človeško odločitev |
| `agent:paused` | Ustavi avtomatizacijo |
| `sensitive` | Zahteva človeški pregled tudi zunaj seznama občutljivih poti |

Predloge in lokalni ukazi ne ustvarjajo oznak. Oznake morajo pred uporabo obstajati v repozitoriju.

## Bralna validacija na GitHubu

Z avtenticiranim GitHub CLI za github.com in pravicami branja repozitorija, issuejev ter PR-jev zaženi iz korena projekta (zamenjaj številko PR-ja).

```sh
node tools/agent-workflow/validate-pr.mjs jurcek210/Fakturto 42 --expect-agent
```

Brez `--expect-agent` človeški PR dobi `not-applicable` in kodo 0 brez upravičenosti do samodejne združitve. Če zaupanja vreden vir označi PR kot agentni, vedno uporabi `--expect-agent`. Zahtevani so GraphQL Bot, login pullfrog in databaseId 226033991. Avtorstvo PR-ja ne dokazuje avtorstva vseh commitov. Drugi boti nimajo dovoljenja po tej politiki.

[github.mjs](github.mjs) bere GraphQL po straneh, vključno z oznakami in katalogom tipov. Izrecni `issueType: null` loči od izpuščenega polja, napake ali delnega odziva. [validate-pr.mjs](validate-pr.mjs) zahteva odprt PR iz istega repozitorija proti main, pripravljen na pregled. Prek closingIssuesReferences zahteva en odprt lokalni issue. Povratni closedByPullRequestsReferences z includeClosedPrs=false mora vrniti samo ta PR. Štejejo tudi povezani osnutki. Povezav samo v prostem besedilu ni mogoče zanesljivo zaznati.

REST seznam datotek vključuje prejšnja imena. Več kot 3000 datotek blokira odločitev. Ponovno branje preveri stabilnost PR-ja in podatkov issueja. Krmilnik ponovi preverjanje pred združitvijo.

`validated` (0) pomeni uspešno povezavo in klasifikacijo, tudi kadar je zahtevana človeška odobritev. `paused` in `blocked` vrneta 1. Pri uporabi modula neposredno obravnavaj tudi vsako izjemo kot blokado. Koda 0 sama nikoli ne dovoljuje združitve.

## Dokaz načrtovanja

Majhna Bug in Task ne potrebujeta dokumenta. Za velik Bug ali Task pripravi
`docs/agent-plans/issue-31.md` za issue 31. Za Feature izberi novo mapo,
npr. `docs/specs/003-izvoz/`. V vsak dokument vključi vrstico `Issue: #31`
z dejansko številko issueja. Za razdelke uporabi spodnje točne naslove
druge ravni, npr. `## Strategija preverjanja`, in vsebinsko besedilo.

| Dokument | Obvezni razdelki | Dodatno za velik Feature |
| --- | --- | --- |
| Načrt velikega Bug ali Task | Implementacija, Strategija preverjanja | — |
| spec.md | Obseg, Kriteriji sprejema | Robni primeri |
| plan.md | Implementacija, Strategija preverjanja | Arhitektura in ADR, Odvisnosti, Tveganja |
| tasks.md | Naloge | Integracijski preizkusi |

[planning.mjs](planning.mjs) iz objektov Git prebere linearno zgodovino od
enoličnega skupnega prednika do glave PR-ja. Dokumenti morajo biti novi glede
na skupnega prednika. Pred prvim commitom, ki spremeni karkoli zunaj zahtevanih
dokumentov (tudi test, README ali dodatno dokumentacijo), morajo biti popolni
v drevesu njegovega starša. Veljavni morajo ostati na zadnjem SHA. V rezultatu sta
`plannedAt` in `firstImplementation`. Preverjanje zavrne skupen commit, manjkajočo
implementacijo, več map Feature, nepopolno zgodovino in združitvene commite.
Uporabi ločene načrtovalne commite pred implementacijo in ohrani zaporedje do pregleda.

To dokazuje zaporedje v trenutnem grafu commitov. Po prepisu zgodovine prvotnega
časa nastanka ni mogoče potrditi. Pregledovalec mora presoditi kakovost vsebine,
dejansko povezavo z zahtevami in primernost obsega.

## GitHub Actions in omejitve

Job `agent-policy-tests` v [CI/CD](../../.github/workflows/ci-cd.yml) testira
predlagano kodo na SHA glave PR-ja oziroma kandidata Merge Queue. Za prevzem
ima samo `contents: read`, brez shranjevanja poverilnic. Node.js 22 in Python
3.12 s PyYAML izvajata teste v ločenih vsebnikih brez omrežja, zapisovanja
v repozitorij in posredovanja žetonov. Uspeh testov ne nadomesti ločene
presoje PR-ja s politiko iz osnovne veje.

[agent-policy](../../.github/workflows/agent-policy.yml) teče ob dogodkih PR proti main
in ima samo bralna dovoljenja. Na runnerju uporabi kodo osnovnega SHA brez namestitve
odvisnosti PR-ja. Ob prvi uvedbi politika še ni na main. V tem primeru prek REST potrdi
človeškega avtorja in glavo PR-ja ter označi pregled kot neuporaben za človeški PR.
Agentni PR brez nameščene osnovne politike zavrne. Spremembe politike same začnejo
veljati šele v prihodnjih pregledih s posodobljeno osnovo.

Job primerja svoj `head_sha` iz API-ja za trenutni poskus z glavo PR dogodka.
[check-pr.mjs](check-pr.mjs) preveri tudi oba SHA iz GraphQL in izvede klasifikacijo
ter načrtovanje. Pred uspešnim zaključkom ponovno prebere glavo PR-ja.
`agent:paused` povzroči neuspeh. `needs-human`, velikost, Feature in občutljive poti
so prikazani v odločitvi o človeški potrditvi. Veljavnosti same odobritve še ne preverjamo.

**Preverjanje še ni končna zaščita za združitev.** Workflow na dogodku pull_request
lahko PR spremeni, tudi če so preverjevalni moduli iz osnovne veje. Ime joba ni dokaz
zaupanja vrednega izvora. Sprememba tipa ali oznak samo na issueju ne sproži PR dogodka.
Prav tako ponovni zagon starega dogodka ne nadomesti preverjanja aktualnega SHA.
Pred obvezno uporabo preveri na GitHubu izvor check-runa, njegov SHA in odziv na nov
commit med pregledom. Potreben je neodvisen izdajatelj končne odločitve ter ponovna
presoja neposredno pred združitvijo.

### Končni pregled in združitev

Po vključitvi v main workflow Agent repair iz zaščitene veje objavi status
`agent-review` na head SHA. Ob zaključku Agent policy, CI/CD Pipeline ali
Pullfrog in ob spremembah oznak, tipa ali stanja issueja osveži status.
Urnik na 15 minut zajame tudi umike človeških odobritev in spremembe niti.
Odločitev je asinhrona. Po spremembah pred ročno združitvijo počakaj na svež
rezultat. GitHub veže status na SHA, zato pri spremembi metapodatkov brez
novega commita do ponovne presoje lahko ostane viden star uspeh.

- Človeški PR dobi uspešen `human-pr` brez agentne klasifikacije.
- Pullfrog potrebuje uspešen CI, preverjen neodvisni pregled istega SHA in
  razrešene niti. `agent:paused` blokira agentni PR.
- Feature, size:large, sensitive, občutljive poti in needs-human zahtevajo
  še človeško odobritev istega SHA in ročno združitev. Krmilnik ponovi tudi
  preverjanje zahtevanih načrtov. Native auto-merge za te PR-je ne nastavljaj.
- Samo majhen Bug ali Task brez teh omejitev je kandidat za samodejno združitev.
  Urnik ali ročni zagon brez dry-run ob vklopljenem stikalu in prazni vrsti
  popravkov izbere največ en PR. Pred klicem GitHub API znova preveri issue,
  tip, velikost, oznake, zaščito in stanje main, preglede in CI. API zahteva
  ujemanje head SHA. Oznak in združitve GitHub ne preverja v isti transakciji.

#### Ročna namestitev

1. Do potrditve zaščite pusti `AGENT_AUTOMATION_ENABLED=false` in na main zahtevaj
   eno človeško odobritev z razveljavitvijo ob novem commitu. V Developer settings
   → GitHub Apps registriraj zasebno aplikacijo brez webhooka, samo z dovoljenjem
   Commit statuses → Read and write. Namesti jo samo na Fakturto. Strežnik ni potreben.
2. V Settings → Environments ustvari `agent-review`. V Selected branches and tags
   dovoli samo vejo main, brez tagov. Client ID shrani kot spremenljivko okolja
   `AGENT_REVIEW_CLIENT_ID`, zasebni ključ PEM pa izključno kot skrivnost tega
   okolja `AGENT_REVIEW_PRIVATE_KEY`. Dostopa ne odobri drugim workflowom.
   Po vključitvi v main počakaj na urnik. Status se objavi tudi ob izključenih
   popravkih, medtem ko `dry_run=true` samo bere. Brez poverilnice objava odpove.
   Na main zahtevaj PR, aktualnost veje, prepoved obhoda in preverjanja lint, build,
   test, e2e, megalinter, agent-policy-tests, agent-policy in `agent-review`.
   Za [pričakovanega izdajatelja](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)
   zadnjega izberi namensko aplikacijo. GitHub Actions in Any source sta neustrezna.
   V zaščiti veje preveri, da ima `agent-review` njen številčni `app_id`. Preveri
   blokado občutljivega PR-ja brez odobritve zadnjega SHA tudi ob istoimenskem
   uspehu drugega workflowa. Šele nato zamenjaj splošno zahtevo po odobritvi
   s pogojno prek `agent-review`. Če vira ne moreš pripeti, ohrani splošno zahtevo.
3. V Settings → Environments ustvari `agent-merge`. Dovoli samo vejo main,
   brez tagov. Kot environment secret `AGENT_MERGE_TOKEN` shrani fine-grained
   PAT samo za Fakturto s Contents: Read and write, brez obhoda zaščite.
   Dovoli merge commits. [GitHub API](https://docs.github.com/en/rest/pulls/pulls#merge-a-pull-request)
   uporabi žeton samo za združitev. Običajni [GITHUB_TOKEN](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow)
   bi preprečil zagon obstoječega deploymenta ob push na main.
4. Pullfrog Auto-merge pusti izključen. Pred vklopom preveri vse odprte PR-je
   in [pravila popravkov](REPAIR.md). Stikalo upravlja tako popravke kot združevanje.

### Merge Queue

[GitHub Merge Queue](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue)
ni na voljo javnemu repozitoriju osebnega računa Fakturto.

Pri `merge_group.checks_requested` CI zažene lint, build, test, e2e in megalinter.
MegaLinter prevzame head_sha in base_sha skupine. Običajni PR uporablja head.sha in
base.sha PR-ja. Komentarji so omejeni na PR-je, objava slike, migracije in namestitve
na push v main. Agent-policy pri skupini izrecno vrne napako. Pred uporabo vrste je
treba zanesljivo povezati kandidatni SHA z vsemi PR-ji in njihovimi aktualnimi SHA.
Za agent-review bo potreben dokaz neodvisnega pregleda vsakega SHA. Za agent-security-gate
bo treba izračunati obseg sprememb skupine in izvesti potrebna preverjanja nad kandidatom.
Preverjanji skupine še nista izvedeni. Status agent-review velja le za posamezne PR-je.

## Testi

Iz korena projekta z Node.js 22 ali novejšim, za teste YAML pa s Python in PyYAML

```sh
node --test 'tools/agent-workflow/*.test.mjs'
python -I tools/agent-workflow/test_workflows.py
actionlint .github/workflows/ci-cd.yml .github/workflows/agent-policy.yml .github/workflows/agent-repair.yml
```

Testi YAML preverjajo matriko dogodkov in pogoje v datotekah. Izvajanje na GitHubovih
runnerjih, oddajo statusov in članstvo skupine preveri ločeno v ustreznem repozitoriju.
