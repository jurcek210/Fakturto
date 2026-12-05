# Fakturto MCP

Lokalni strežnik TypeScript ESM uporablja uradni MCP SDK in komunicira s Codexom prek STDIO. Zaledje Fakturto kliče prek REST API-ja in prepusti preverjanje vlog, dostopa ter sprememb statusa obstoječim pravilom zaledja.

## Namestitev in preverjanje

Uporabi Node.js 22.13 ali novejši popravek veje 22. V PowerShellu iz korena repozitorija:

```powershell
Set-Location .\mcp-server
node --version
npm.cmd ci
npm.cmd run lint
npm.cmd run build
npm.cmd test
npm.cmd audit --omit=dev
```

`@modelcontextprotocol/sdk@1.32.2` je pripeta izdaja uradne vzdrževalne veje v1. Preizkus ESM importa izdaje v2.4.0 je v razvojnem okolju blokiral dostop do npm. Avtor [prijave #3166](https://github.com/modelcontextprotocol/typescript-sdk/issues/3166) je ob zaprtju potrdil, da mu je svež prenos odpravil težavo s predpomnilnikom. Lokalni ESM import in varnostni pregled pripete izdaje preveri po namestitvi:

```powershell
node --input-type=module -e "await import('@modelcontextprotocol/sdk/server/mcp.js'); await import('@modelcontextprotocol/sdk/server/stdio.js'); await import('@modelcontextprotocol/sdk/client/stdio.js'); console.log('ESM OK')"
```

Za ponovitev preverjanja v2.4.0 uporabi ločeno, prazno mapo in svež predpomnilnik. Ta preizkus ne posega v odvisnosti Fakturta.

```powershell
$fakturtoProbe = New-Item -ItemType Directory -Path (Join-Path ([System.IO.Path]::GetTempPath()) ("fakturto-mcp-" + [guid]::NewGuid()))
Push-Location $fakturtoProbe.FullName
try {
    npm.cmd install --no-save --no-package-lock --ignore-scripts --cache .\npm-cache @modelcontextprotocol/server@2.4.0
    if ($LASTEXITCODE -ne 0) { throw "Namestitev MCP SDK 2.4.0 ni uspela." }
    node --input-type=module -e "await import('@modelcontextprotocol/server'); await import('@modelcontextprotocol/server/stdio'); console.log('ESM OK')"
} finally {
    Pop-Location
}
```

## Zagon in seja

| Okoljska spremenljivka | Vrednost |
| --- | --- |
| `FAKTURTO_API_URL` | Izvor lokalnega HTTP(S) API-ja, na primer `http://127.0.0.1:3000`. Dovoljena sta naslova `127.0.0.1` in `[::1]`. |
| `FAKTURTO_EMAIL` | E-pošta ločenega aktivnega računovodje, dodeljenega sintetični stranki. |
| `FAKTURTO_PASSWORD` | Geslo tega računa, posredovano prek okolja procesa. |

Zgrajeni proces zaženeš z `node dist/index.js`. STDIO na standardnem izhodu prenaša protokol MCP, diagnostika zagona pa je na standardnem toku napak. Prijava se izvede ob prvem klicu orodja. Dostopni žeton in rotirani osvežitveni piškotek sta v pomnilniku do konca procesa. Sočasni klici počakajo na skupno prijavo ali osvežitev. HTTP preusmeritve so zavrnjene. Po zavrnitvi prijave se branje lahko ponovi enkrat. Po nejasnem izidu zapisa uporabi `get_invoice` za preverjanje, preden se odločiš za ponovitev.

## Orodja in resource

| Orodje | Argumenti | Rezultat |
| --- | --- | --- |
| `list_clients` | Neobvezni `page`, `pageSize` (1–500), `search` (ime ali davčna številka), `includeInactive` (privzeto `false`). | Stran dostopnih strank z ID-jem, imenom in oznako aktivnosti. |
| `list_invoices` | Neobvezni `page`, `pageSize` (1–100), `status` (seznam statusov), `clientId` (UUID), `search` (izdajatelj ali sklic), `sort` (`newest` ali `dueDate`). | Stran dostopnih računov z izbranimi poslovnimi polji. |
| `get_invoice` | `invoiceId` (UUID). | Podatki računa, status, datum plačila in metapodatki dokumentov. |
| `mark_invoice_paid` | `invoiceId` (UUID), `paidOn` (YYYY-MM-DD, največ danes v `Europe/Ljubljana`). | ID, status `PAID` in datum plačila. Orodje evidentira plačilo in ne izvede bančnega nakazila. |

Seznama privzeto vrneta prvo stran z največ 20 postavkami in podatki o paginaciji. Za zapis ima pravico administrator ali dodeljeni računovodja, ko je račun v stanju `READY_FOR_PAYMENT`. Resource `fakturto://data-model` opisuje povezave entitet, vloge in prehode statusov na sintetičnem primeru.

## Lokalna priprava demonstracije

Zaganjalnik `demo/start.mjs` je ločeno razvojno orodje za pripravo sintetičnih zapisov. Pred zapisom preveri objavo vrat kontejnerja `fakturto-agent-test-db`, nato prek iste povezave kot za zapis preveri bazo `fakturto_registration_t01`, vlogo `fakturto_test` in PostgreSQL 17 na `127.0.0.1:55432`. Vsak uspešen zagon v eni transakciji ustvari novega aktivnega računovodjo, eno dodeljeno sintetično stranko in en sintetičen račun v stanju `READY_FOR_PAYMENT`. Migracije morajo biti že uporabljene. Zaledje se zažene na `127.0.0.1:3100` z ločeno začasno shrambo in naključnim ključem JWT za ta proces.

V prvem PowerShellu iz korena projekta zgradi zaledje in zaženi pripravo. Uporabi obstoječe geslo **testne baze** in izberi novo geslo **računa MCP** z vsaj 12 znaki. Gesli vnesi v skrita poziva. Po izpisu potrjene baze, naslova in identifikatorjev pusti terminal odprt.

```powershell
Set-Location C:\Sola\Fakturto
npm.cmd --prefix .\backend run build
if ($LASTEXITCODE -ne 0) { throw "Gradnja zaledja ni uspela." }

$fakturtoDbSecret = Read-Host 'Geslo baze fakturto_registration_t01 za fakturto_test' -AsSecureString
$fakturtoAccountSecret = Read-Host 'Novo geslo računa MCP' -AsSecureString
try {
    $env:FAKTURTO_DEMO_DB_PASSWORD = [System.Net.NetworkCredential]::new('', $fakturtoDbSecret).Password
    $env:FAKTURTO_DEMO_ACCOUNT_PASSWORD = [System.Net.NetworkCredential]::new('', $fakturtoAccountSecret).Password
    node .\mcp-server\demo\start.mjs
    if ($LASTEXITCODE -ne 0) { throw "Priprava demonstracije ni uspela." }
} finally {
    Remove-Item Env:FAKTURTO_DEMO_DB_PASSWORD, Env:FAKTURTO_DEMO_ACCOUNT_PASSWORD -ErrorAction SilentlyContinue
    $fakturtoDbSecret.Dispose()
    $fakturtoAccountSecret.Dispose()
}
```

Poverilnici se posredujeta prek okolja procesa. Zaganjalnik geslo uporabnika shrani v testni bazi kot zgoščeno vrednost Argon2 in izpiše le naslov, e-pošto ter ID-je. Za ustavitev zaledja uporabi `Ctrl+C`. Ustvarjeni sintetični zapisi ostanejo v namenski bazi.

## Predlagana povezava s Codexom v VS Code

V uporabniški `~/.codex/config.toml` po pripravi lokalnega testnega zaledja dodaj spodnji vnos. Poverilnici naj bosta na voljo v okolju, iz katerega se zažene VS Code. V konfiguraciji uporabi samo imeni spremenljivk. Za `command` lahko navedeš absolutno pot do izbranega `node.exe` različice 22.

```toml
[mcp_servers.fakturto]
command = "node"
cwd = "C:/Sola/Fakturto/mcp-server"
args = ["dist/index.js"]
env_vars = ["FAKTURTO_API_URL", "FAKTURTO_EMAIL", "FAKTURTO_PASSWORD"]

[mcp_servers.fakturto.tools.mark_invoice_paid]
approval_mode = "prompt"
```

Pred zagonom iz drugega PowerShella zapri vsa okna VS Code, da novi proces podeduje okolje. Nato uporabi e-pošto, ki jo je izpisal zaganjalnik, in ponovno vnesi izbrano geslo računa MCP.

```powershell
Set-Location C:\Sola\Fakturto
if (Get-Process -Name Code -ErrorAction SilentlyContinue) {
    throw "Pred zagonom zaprite vsa okna VS Code."
}
$env:FAKTURTO_API_URL = 'http://127.0.0.1:3100'
$env:FAKTURTO_EMAIL = Read-Host 'E-pošta računa MCP iz izpisa zaganjalnika'
$fakturtoMcpSecret = Read-Host 'Geslo računa MCP' -AsSecureString
try {
    $env:FAKTURTO_PASSWORD = [System.Net.NetworkCredential]::new('', $fakturtoMcpSecret).Password
    code --new-window .
} finally {
    Remove-Item Env:FAKTURTO_PASSWORD, Env:FAKTURTO_EMAIL, Env:FAKTURTO_API_URL -ErrorAction SilentlyContinue
    $fakturtoMcpSecret.Dispose()
}
```

Po ponovnem zagonu razširitve preveri orodja v meniju **MCP servers**. Pri demonstraciji uporabi namensko lokalno okolje s sintetičnimi podatki.

1. Pokliči `list_invoices` z `clientId` sintetične stranke in `status: ["READY_FOR_PAYMENT"]`.
2. Pokliči `mark_invoice_paid` z UUID iz prvega klica in veljavnim sintetičnim datumom plačila.
3. Pokliči `get_invoice` za isti UUID in preveri `PAID` ter datum.

Avtomatizirani testi uporabljajo lokalni nadomestek REST API-ja. Preizkus STDIO zažene zgrajeni strežnik kot podproces ter prek uradnega odjemalca odkrije, bere in kliče registrirane zmožnosti.

## Rezultati praktične demonstracije

Uspešna demonstracija je potekala v **Codex CLI** na lokalnem okolju s sintetičnimi podatki. CLI je zaznal štiri orodja in vir `fakturto://data-model`.

| Klic | Argumenti | Bistveni rezultat |
| --- | --- | --- |
| `list_clients` | `{"includeInactive":true}` | Ena dostopna stranka, **Sintetična stranka MCP**, z ID-jem `8593ea11-d733-4c71-a46c-b1d70cb2692d` in `isActive: true`. |
| `list_invoices` | `{"clientId":"8593ea11-d733-4c71-a46c-b1d70cb2692d","status":["READY_FOR_PAYMENT"]}` | En sintetični račun `MCP-DEMO-610507b7-cc19-493d-9070-e1a243d5beb2` za 42 EUR, z ID-jem `ef2511a3-a689-410b-92c7-0729dc1539a6`, statusom `READY_FOR_PAYMENT` in `paidOn: null`. |
| `mark_invoice_paid` | `{"invoiceId":"ef2511a3-a689-410b-92c7-0729dc1539a6","paidOn":"2026-12-04"}` | Evidentirano plačilo za isti ID. Vrnjena sta bila `PAID` in `paidOn: 2026-12-04T00:00:00.000Z`. |
| `get_invoice` | `{"invoiceId":"ef2511a3-a689-410b-92c7-0729dc1539a6"}` | Ponovno branje istega računa je potrdilo shranjeni status `PAID` in `paidOn: 2026-12-04T00:00:00.000Z`. |

Prehod statusa računa je bil **`READY_FOR_PAYMENT` → `PAID`**.

### Posnetki zaslona iz Codex CLI

![list_clients je vrnil eno aktivno sintetično stranko](screenshots/image1.png)

![list_invoices je vrnil sintetični račun v statusu READY_FOR_PAYMENT](screenshots/image4.png)

![mark_invoice_paid je vrnil status PAID in datum plačila](screenshots/image3.png)

![get_invoice je potrdil shranjeni status PAID in datum plačila](screenshots/image2.png)

### Preverjanja paketa MCP

| Preverjanje na Node.js 22.23.5 | Rezultat |
| --- | --- |
| `npm run lint` | Uspešno |
| `npm run build` | Uspešno |
| `npm test` | 15/15 uspešnih testov |
| `npm audit --omit=dev` | 0 ranljivosti |

### Opažanja v okolju Windows

Razširitev Codex za VS Code je zaznala konfiguracijo strežnika, vendar v njej orodja niso bila dostopna. Med pripravo demonstracije so se pojavile težave s peskovnikom Windows in ponovnim inicializiranjem Codexa. Dokončni vzrok teh težav ni bil potrjen. Vsi štirje klici so bili uspešno izvedeni v Codex CLI.
