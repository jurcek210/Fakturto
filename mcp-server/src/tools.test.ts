import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterEach, expect, it } from "vitest";
import {
  clientId, firstToken, invoiceId, json, mockApi, requestBody, testEmail, testPassword,
} from "./mockApi.js";

let mock: Awaited<ReturnType<typeof mockApi>> | undefined;
let mcp: Client | undefined;

afterEach(async () => {
  try {
    await mcp?.close();
  } finally {
    await mock?.close();
    mcp = undefined;
    mock = undefined;
  }
});

it("prek STDIO odkrije in uporablja štiri orodja ter bere statični resource", async () => {
  const paths: string[] = [];
  let paymentAttempted = false;
  const invoice = {
    id: invoiceId, status: "READY_FOR_PAYMENT", issuerName: "Demo d.o.o.",
    invoiceNumber: "DEMO-001", issueDate: null, dueDate: null, amount: "42.00", currency: "EUR",
    paymentReference: null, paidOn: null, issuerIban: "filtered-iban",
    client: { id: clientId, name: "Demo", iban: "filtered-client-iban" },
  };
  const page = { total: 1, page: 1, pageSize: 20, totalPages: 1 };
  mock = await mockApi(async (req, res) => {
    paths.push(req.url ?? "");
    const url = new URL(req.url ?? "", "http://127.0.0.1");
    if (url.pathname === "/api/auth/login") {
      res.setHeader("Set-Cookie", "refresh_token=private-cookie; HttpOnly");
      return json(res, 200, { accessToken: firstToken });
    }
    expect(req.headers.authorization).toBe(`Bearer ${firstToken}`);
    if (url.pathname === "/api/clients") {
      return json(res, 200, { ...page, items: [{
        id: clientId, name: "Demo", taxNumber: "filtered-tax-number", isActive: true,
      }] });
    }
    if (url.pathname === "/api/invoices") return json(res, 200, { ...page, items: [invoice] });
    if (url.pathname === `/api/invoices/${invoiceId}`) {
      return json(res, 200, { ...invoice, documents: [], uploadedBy: { fullName: "filtered-name" } });
    }
    if (url.pathname === `/api/invoices/${invoiceId}/mark-paid`) {
      expect(req.method).toBe("POST");
      expect(await requestBody(req)).toEqual({ paidOn: "2020-01-02" });
      if (paymentAttempted) return json(res, 409, { error: `${firstToken} ${testPassword}` });
      paymentAttempted = true;
      return json(res, 200, { ...invoice, status: "PAID", paidOn: "2020-01-02T00:00:00.000Z" });
    }
    json(res, 404, { error: testEmail });
  });

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL("../dist/index.js", import.meta.url))],
    env: mock.env,
    stderr: "pipe",
  });
  let diagnostics = "";
  transport.stderr?.on("data", (chunk: Buffer) => { diagnostics += chunk.toString(); });
  mcp = new Client({ name: "fakturto-test", version: "1.0.0" });
  await mcp.connect(transport);
  const { tools } = await mcp.listTools();
  expect(tools.map((tool) => tool.name).sort())
    .toEqual(["get_invoice", "list_clients", "list_invoices", "mark_invoice_paid"]);
  expect(tools.find((tool) => tool.name === "get_invoice")?.annotations?.readOnlyHint).toBe(true);
  expect(tools.find((tool) => tool.name === "mark_invoice_paid")?.annotations?.readOnlyHint).toBe(false);
  const { resources } = await mcp.listResources();
  expect(resources.map((resource) => resource.uri)).toEqual(["fakturto://data-model"]);
  expect(await mcp.readResource({ uri: "fakturto://data-model" }))
    .toMatchObject({ contents: [{ mimeType: "text/markdown", text: expect.stringContaining("READY_FOR_PAYMENT") }] });
  expect(paths).toEqual([]);

  for (const [name, args] of [
    ["get_invoice", { invoiceId: "invalid" }],
    ["list_clients", { pageSize: 501 }],
    ["list_invoices", { status: ["UNKNOWN"] }],
    ["mark_invoice_paid", { invoiceId, paidOn: "2999-01-01" }],
    ["mark_invoice_paid", { invoiceId, paidOn: "2020-02-30" }],
  ] as const) {
    expect(await mcp.callTool({ name, arguments: args })).toMatchObject({ isError: true });
  }
  expect(paths).toEqual([]);

  const replies = [
    await mcp.callTool({ name: "list_clients", arguments: { search: "Demo & Co", includeInactive: true } }),
    await mcp.callTool({ name: "list_invoices", arguments: { status: ["READY_FOR_PAYMENT", "PAID"], clientId } }),
    await mcp.callTool({ name: "get_invoice", arguments: { invoiceId } }),
    await mcp.callTool({ name: "mark_invoice_paid", arguments: { invoiceId, paidOn: "2020-01-02" } }),
  ];
  for (const reply of replies) expect(reply.isError).not.toBe(true);
  expect(JSON.stringify(replies[3])).toContain("2020-01-02");
  expect(paths).toEqual([
    "/api/auth/login",
    "/api/clients?page=1&pageSize=20&search=Demo+%26+Co&includeInactive=true",
    `/api/invoices?page=1&pageSize=20&status=READY_FOR_PAYMENT%2CPAID&clientId=${clientId}&sort=newest`,
    `/api/invoices/${invoiceId}`,
    `/api/invoices/${invoiceId}/mark-paid`,
  ]);
  const conflict = await mcp.callTool({ name: "mark_invoice_paid", arguments: { invoiceId, paidOn: "2020-01-02" } });
  expect(conflict.isError).toBe(true);
  expect(JSON.stringify(conflict)).toContain("409");
  const absent = await mcp.callTool({
    name: "get_invoice", arguments: { invoiceId: "99f33b41-2d8f-4d1d-a604-5b67ff60ce62" },
  });
  expect(absent.isError).toBe(true);
  expect(JSON.stringify(absent)).toContain("404");
  const observed = JSON.stringify({ replies, conflict, absent, diagnostics });
  for (const sensitive of [testEmail, testPassword, firstToken, "private-cookie",
    "filtered-iban", "filtered-client-iban", "filtered-tax-number", "filtered-name"]) {
    expect(observed).not.toContain(sensitive);
  }
}, 15_000);
