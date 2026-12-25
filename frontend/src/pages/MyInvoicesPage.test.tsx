// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { apiFetch } from "../auth";
import type { InvoiceListItem, InvoiceStatus } from "../invoices";
import MyInvoicesPage from "./MyInvoicesPage";

vi.mock("../auth", () => ({ apiFetch: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

function invoice(overrides: Partial<InvoiceListItem> = {}): InvoiceListItem {
  return {
    id: "invoice-a",
    status: "IN_REVIEW",
    issuerName: "Izdajatelj A",
    issuerIban: null,
    invoiceNumber: null,
    issueDate: null,
    dueDate: null,
    amount: null,
    currency: "EUR",
    paymentReference: null,
    paymentPurpose: null,
    statusReason: null,
    paidOn: null,
    createdAt: "2026-11-08T23:30:00.000Z",
    client: { id: "client-a", name: "Podjetje A" },
    ...overrides,
  };
}

function response(
  items: InvoiceListItem[],
  page = 1,
  totalPages = 1,
  total = items.length,
) {
  return Response.json({ items, total, page, totalPages });
}

function mount() {
  render(
    <MemoryRouter>
      <MyInvoicesPage />
    </MemoryRouter>,
  );
}

it("shows localized amounts, dates, missing values and document links", async () => {
  vi.mocked(apiFetch).mockResolvedValueOnce(
    response([
      invoice({ amount: "1240.5", dueDate: "2026-12-01" }),
      invoice({
        id: "invoice-b",
        issuerName: null,
        amount: "0",
        currency: "USD",
        client: { id: "client-b", name: "Podjetje B" },
      }),
      invoice({ id: "invoice-c" }),
    ]),
  );
  mount();
  const table = await screen.findByRole("table");
  const [, first, second, third] = within(table).getAllByRole("row");
  expect(
    within(table).getByRole("columnheader", { name: "Podjetje" }),
  ).toBeTruthy();
  expect(within(first).getByText("1.240,50 €")).toBeTruthy();
  expect(within(first).getByText("8. 11. 2026")).toBeTruthy();
  expect(within(first).getByText("1. 12. 2026")).toBeTruthy();
  expect(within(second).getByText("0,00 USD")).toBeTruthy();
  expect(within(second).getByText("Podjetje B")).toBeTruthy();
  expect(within(second).getAllByText("–")).toHaveLength(2);
  expect(within(third).getAllByText("–")).toHaveLength(2);
  expect(
    within(first)
      .getByRole("link", { name: "Ogled in tisk" })
      .getAttribute("href"),
  ).toBe("/invoices/invoice-a/document");
});

it("preserves client status labels, payment dates and return reasons", async () => {
  const statuses: [InvoiceStatus, string][] = [
    ["UPLOADED", "V obdelavi"],
    ["PROCESSING", "V obdelavi"],
    ["IN_REVIEW", "V obdelavi"],
    ["READY_FOR_PAYMENT", "Pripravljen za plačilo"],
    ["PAID", "Plačan dne 10. 1. 2025"],
    ["ARCHIVED", "Plačan"],
    ["RETURNED", "Vrnjen"],
    ["REJECTED", "Zavrnjen"],
  ];
  vi.mocked(apiFetch).mockResolvedValueOnce(
    response(
      statuses.map(([status]) =>
        invoice({
          id: status,
          status,
          paidOn: status === "PAID" ? "2025-01-10" : null,
          statusReason:
            status === "RETURNED" ? "Manjka druga stran računa." : null,
        }),
      ),
    ),
  );
  mount();
  const table = await screen.findByRole("table");
  const rows = within(table).getAllByRole("row").slice(1);
  statuses.forEach(([status, label], index) => {
    const badge = within(rows[index]).getByText(label);
    expect(badge.getAttribute("data-status")).toBe(status);
  });
  expect(screen.getByText("Manjka druga stran računa.")).toBeTruthy();
  expect(
    within(table).queryByRole("columnheader", { name: "Podjetje" }),
  ).toBeNull();
});

it("distinguishes an empty list from an empty filter and allows clearing the filter", async () => {
  vi.mocked(apiFetch)
    .mockResolvedValueOnce(response([]))
    .mockResolvedValueOnce(response([]))
    .mockResolvedValueOnce(response([invoice()]));
  mount();
  await screen.findByText("Ni računov.");
  expect(
    screen.getByRole("link", { name: /Naloži račun/ }).getAttribute("href"),
  ).toBe("/upload");
  const paid = screen.getByRole("button", { name: "Plačani" });
  fireEvent.click(paid);
  expect(paid.getAttribute("aria-pressed")).toBe("true");
  expect(screen.queryByText("Ni računov.")).toBeNull();
  await screen.findByText("Ni računov z izbranim statusom.");
  expect(apiFetch).toHaveBeenLastCalledWith(
    "/api/invoices?page=1&status=PAID%2CARCHIVED",
  );
  fireEvent.click(screen.getByRole("button", { name: "Prikaži vse račune" }));
  await screen.findByRole("table");
  expect(apiFetch).toHaveBeenLastCalledWith("/api/invoices?page=1&status=");
});

it("retains pagination and resets the page when filtering", async () => {
  vi.mocked(apiFetch)
    .mockResolvedValueOnce(response([invoice()], 1, 3))
    .mockResolvedValueOnce(response([invoice({ id: "invoice-b" })], 2, 3))
    .mockResolvedValueOnce(response([]));
  mount();
  await screen.findByText("Stran 1 / 3");
  const next = screen.getByRole("button", { name: "Naprej →" });
  next.focus();
  fireEvent.click(next);
  expect(document.activeElement).toBe(next);
  await screen.findByText("Stran 2 / 3");
  expect(document.activeElement).toBe(next);
  expect(apiFetch).toHaveBeenLastCalledWith("/api/invoices?page=2&status=");
  fireEvent.click(screen.getByRole("button", { name: "Vrnjeni" }));
  await screen.findByText("Ni računov z izbranim statusom.");
  expect(apiFetch).toHaveBeenLastCalledWith(
    "/api/invoices?page=1&status=RETURNED",
  );
});

it("allows returning to the first page if invoices disappear from the current page", async () => {
  vi.mocked(apiFetch)
    .mockResolvedValueOnce(response([invoice()], 1, 2, 21))
    .mockResolvedValueOnce(response([], 2, 1, 1))
    .mockResolvedValueOnce(response([invoice()]));
  mount();
  await screen.findByText("Stran 1 / 2");
  fireEvent.click(screen.getByRole("button", { name: "Naprej →" }));
  await screen.findByText("Na tej strani ni računov.");
  expect(screen.queryByText("Ni računov.")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Na prvo stran" }));
  await screen.findByRole("table");
  expect(apiFetch).toHaveBeenLastCalledWith("/api/invoices?page=1&status=");
});

it("does not show an empty list when the request fails", async () => {
  vi.mocked(apiFetch).mockResolvedValueOnce(
    new Response(null, { status: 500 }),
  );
  mount();
  expect(screen.getByRole("status").textContent).toBe("Nalaganje računov …");
  expect((await screen.findByRole("alert")).textContent).toContain(
    "Računov ni bilo mogoče naložiti",
  );
  expect(screen.queryByText("Ni računov.")).toBeNull();
});
