import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

const uri = "fakturto://data-model";
const dataModel = `# Podatkovni model Fakturta

Stranka (Client) ima več računov (Invoice). Račun pripada eni stranki.
Račun ima lahko več dokumentov (Document), na primer ORIGINAL in PAYMENT_CONFIRMATION.
Fakturto ob evidentiranju plačila na računu zabeleži datum in uporabnika.

- ADMIN vidi vse stranke in račune.
- ACCOUNTANT vidi račune dodeljenih strank in lahko evidentira njihova plačila.
- CLIENT vidi račune strank, pri katerih ima članstvo.

| Iz | V | Kdo |
| --- | --- | --- |
| UPLOADED | PROCESSING ali IN_REVIEW | Sistem |
| PROCESSING | IN_REVIEW | Sistem |
| IN_REVIEW | READY_FOR_PAYMENT, RETURNED ali REJECTED | ACCOUNTANT, ADMIN |
| RETURNED | PROCESSING | CLIENT, ACCOUNTANT, ADMIN |
| READY_FOR_PAYMENT | PAID | ACCOUNTANT, ADMIN |
| PAID | ARCHIVED | Sistem, ADMIN |

REJECTED in ARCHIVED nimata izhodnih prehodov. Tabela opisuje domenska
pravila. Edini prehod, ki ga izpostavlja MCP, je READY_FOR_PAYMENT → PAID.

Sintetični primer: podjetje Demo d.o.o. ima račun DEMO-001 za 42,00 EUR.
Dodeljeni računovodja lahko za ta račun v statusu READY_FOR_PAYMENT evidentira datum plačila.
`;

export function registerDataModel(server: McpServer) {
  server.registerResource("data-model", uri, {
    description: "Entitete, dostop uporabniških vlog in življenjski cikel računov v Fakturtu.",
    mimeType: "text/markdown",
  }, () => ({ contents: [{ uri, mimeType: "text/markdown", text: dataModel }] }));
}
