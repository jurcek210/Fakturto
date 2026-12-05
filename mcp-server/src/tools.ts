import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { FakturtoError, type FakturtoApi } from "./fakturtoApi.js";

const status = z.enum([
  "UPLOADED", "PROCESSING", "IN_REVIEW", "RETURNED", "REJECTED",
  "READY_FOR_PAYMENT", "PAID", "ARCHIVED",
]);
const clientRef = z.object({ id: z.uuid(), name: z.string() });
const client = clientRef.extend({ isActive: z.boolean() });
const nullableText = z.string().nullable();
const invoice = z.object({
  id: z.uuid(),
  status,
  issuerName: nullableText,
  invoiceNumber: nullableText,
  issueDate: nullableText,
  dueDate: nullableText,
  amount: z.union([z.string(), z.number()]).nullable(),
  currency: z.string().nullable(),
  paymentReference: nullableText,
  paidOn: nullableText,
  client: clientRef,
});
const invoiceDetail = invoice.extend({
  documents: z.array(z.object({
    id: z.uuid(),
    kind: z.enum(["ORIGINAL", "PAYMENT_CONFIRMATION"]),
    mimeType: z.string(),
  })),
});
const paidInvoice = z.object({ id: z.uuid(), status: z.literal("PAID"), paidOn: z.string() });

function pageOf<T extends z.ZodType>(item: T) {
  return z.object({
    items: z.array(item),
    total: z.number().int().nonnegative(),
    page: z.number().int().positive(),
    pageSize: z.number().int().positive(),
    totalPages: z.number().int().nonnegative(),
  });
}

const page = z.number().int().min(1).max(2_147_483_647).default(1).describe("Številka strani od 1 naprej.");
const search = z.string().trim().optional();
const invoiceId = z.uuid().describe("UUID računa v Fakturtu.");
const slovenianDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Ljubljana", dateStyle: "short" });

function endpoint(path: string, filters: Record<string, string | number | boolean | string[] | undefined>) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined) query.set(key, String(value));
  }
  return `${path}?${query}`;
}

async function result<T>(operation: () => Promise<unknown>, schema: z.ZodType<T>, write = false) {
  try {
    const parsed = schema.safeParse(await operation());
    if (!parsed.success) {
      throw new FakturtoError(write
        ? "Izid zapisa ni potrjen. Pred ponovitvijo preverite status in datum z get_invoice."
        : "Fakturto je vrnil nepričakovano obliko podatkov.");
    }
    return { content: [{ type: "text" as const, text: JSON.stringify(parsed.data) }] };
  } catch (error) {
    const message = error instanceof FakturtoError ? error.message : "Zahteve ni bilo mogoče obdelati.";
    const httpStatus = error instanceof FakturtoError ? error.status : undefined;
    return {
      isError: true,
      content: [{ type: "text" as const, text: JSON.stringify({ error: message, httpStatus }) }],
    };
  }
}

export function registerTools(server: McpServer, api: FakturtoApi) {
  const readOnly = { readOnlyHint: true, openWorldHint: false };
  server.registerTool("list_clients", {
    description: "Poišče stranke, ki so dostopne prijavljenemu uporabniku. Rezultati so razvrščeni po imenu.",
    annotations: readOnly,
    inputSchema: z.strictObject({
      page,
      pageSize: z.number().int().min(1).max(500).default(20).describe("Število strank na strani."),
      search: search.describe("Del imena ali davčne številke stranke."),
      includeInactive: z.boolean().default(false).describe("Vključi tudi neaktivne stranke."),
    }),
  }, (filters) => result(() => api.call(endpoint("/api/clients", filters)), pageOf(client)));

  server.registerTool("list_invoices", {
    description: "Vrne stran dostopnih računov z neobveznimi filtri in razvrstitvijo.",
    annotations: readOnly,
    inputSchema: z.strictObject({
      page,
      pageSize: z.number().int().min(1).max(100).default(20).describe("Število računov na strani."),
      status: z.array(status).min(1).optional().describe("Vključi račune z enim od navedenih statusov."),
      clientId: z.uuid().optional().describe("Omeji seznam na UUID stranke."),
      search: search.describe("Del imena izdajatelja ali sklica plačila."),
      sort: z.enum(["newest", "dueDate"]).default("newest").describe("Najnovejši najprej ali po zapadlosti."),
    }),
  }, (filters) => result(() => api.call(endpoint("/api/invoices", filters)), pageOf(invoice)));

  server.registerTool("get_invoice", {
    description: "Prikaže poslovne podatke, status plačila in metapodatke dokumentov dostopnega računa.",
    annotations: readOnly,
    inputSchema: z.strictObject({ invoiceId }),
  }, ({ invoiceId }) => result(() => api.call(`/api/invoices/${invoiceId}`), invoiceDetail));

  server.registerTool("mark_invoice_paid", {
    description: "Evidentira plačilo računa v statusu READY_FOR_PAYMENT. Orodje ne izvede bančnega nakazila.",
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    inputSchema: z.strictObject({
      invoiceId,
      paidOn: z.iso.date()
        .refine((date) => date <= slovenianDate.format(new Date()), "Datum plačila ne sme biti v prihodnosti.")
        .describe("Datum plačila YYYY-MM-DD po slovenskem koledarju, največ danes."),
    }),
  }, ({ invoiceId, paidOn }) => result(
    () => api.call(`/api/invoices/${invoiceId}/mark-paid`, { paidOn }),
    paidInvoice,
    true,
  ));
}
