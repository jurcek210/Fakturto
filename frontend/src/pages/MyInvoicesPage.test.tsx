// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { apiFetch } from "../auth";
import MyInvoicesPage from "./MyInvoicesPage";

vi.mock("../auth", () => ({ apiFetch: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it("counts only displayed invoices and updates the count when filtering", async () => {
  const invoice = {
    id: "a",
    status: "UPLOADED",
    client: { id: "client", name: "Podjetje" },
    amount: null,
  };
  vi.mocked(apiFetch)
    .mockResolvedValueOnce(
      Response.json({
        items: Array.from({ length: 20 }, (_, index) => ({
          ...invoice,
          id: String(index),
        })),
        total: 21,
        page: 1,
        totalPages: 2,
      }),
    )
    .mockResolvedValueOnce(
      Response.json({ items: [invoice], total: 21, page: 2, totalPages: 2 }),
    )
    .mockResolvedValueOnce(
      Response.json({ items: [], total: 0, page: 1, totalPages: 0 }),
    );

  render(
    <MemoryRouter>
      <MyInvoicesPage />
    </MemoryRouter>,
  );

  await screen.findByText("Število računov: 20");
  fireEvent.click(screen.getByRole("button", { name: "Naprej →" }));
  await screen.findByText("Stran 2 / 2");
  await screen.findByText("Število računov: 1");
  fireEvent.click(screen.getByRole("button", { name: "Vrnjeni" }));
  await screen.findByText("Število računov: 0");
  expect(apiFetch).toHaveBeenLastCalledWith(
    "/api/invoices?page=1&status=RETURNED",
  );
  expect(screen.getByText("Ni računov.")).toBeTruthy();
});
