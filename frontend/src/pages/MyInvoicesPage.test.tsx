// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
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
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  );
  expect(screen.getByText("Ni računov.")).toBeTruthy();
});

it("keeps the selected filter and its error when the old request finishes late", async () => {
  let finish!: (response: Response) => void;
  const pending = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  vi.mocked(apiFetch)
    .mockReturnValueOnce(pending)
    .mockResolvedValueOnce(new Response(null, { status: 503 }));
  render(
    <MemoryRouter>
      <MyInvoicesPage />
    </MemoryRouter>,
  );
  expect(screen.getByRole("status").textContent).toContain("Nalaganje");
  fireEvent.click(screen.getByRole("button", { name: "Plačani" }));
  await screen.findByRole("alert");
  await act(async () => {
    finish(Response.json({ items: [], totalPages: 0 }));
  });
  expect(screen.getByRole("button", { pressed: true }).textContent).toBe(
    "Plačani",
  );
  expect(screen.getByRole("alert").textContent).toContain(
    "Seznama ni bilo mogoče naložiti",
  );
  expect(screen.queryByText("Ni računov.")).toBeNull();
});
