// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { apiFetch } from "../auth";
import InvoiceDocumentPage from "./InvoiceDocumentPage";

vi.mock("../auth", () => ({ apiFetch: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

function mount() {
  return render(
    <MemoryRouter initialEntries={["/invoices/invoice-a/document"]}>
      <Routes>
        <Route
          path="/invoices/:id/document"
          element={<InvoiceDocumentPage />}
        />
      </Routes>
    </MemoryRouter>,
  );
}

it("requests only an original, opens the PDF viewer and releases the object URL", async () => {
  const revoke = vi.fn();
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL = () => "blob:original";
      static revokeObjectURL = revoke;
    },
  );
  vi.mocked(apiFetch)
    .mockResolvedValueOnce(
      Response.json({
        id: "invoice-a",
        invoiceNumber: "123",
        documents: [
          {
            id: "original",
            kind: "ORIGINAL",
            mimeType: "application/pdf",
            originalFilename: "racun.pdf",
          },
          {
            id: "proof",
            kind: "PAYMENT_CONFIRMATION",
            mimeType: "application/pdf",
            originalFilename: "potrdilo.pdf",
          },
        ],
      }),
    )
    .mockResolvedValueOnce(new Response("PDF"));
  const { unmount } = mount();
  const link = await screen.findByRole("link", { name: "Odpri za tiskanje" });
  expect(link.getAttribute("href")).toBe("blob:original");
  expect(link.getAttribute("target")).toBe("_blank");
  expect(vi.mocked(apiFetch).mock.calls.map(([url]) => url)).toEqual([
    "/api/invoices/invoice-a",
    "/api/invoices/invoice-a/documents/original/file",
  ]);
  const signal = vi.mocked(apiFetch).mock.lastCall?.[1]?.signal;
  unmount();
  expect(signal?.aborted).toBe(true);
  expect(revoke).toHaveBeenCalledWith("blob:original");
});

it.each(["image/jpeg", "image/png"])(
  "enables printing %s after decoding",
  async (mimeType) => {
    vi.stubGlobal(
      "URL",
      class extends URL {
        static createObjectURL = () => "blob:image";
        static revokeObjectURL = vi.fn();
      },
    );
    vi.mocked(apiFetch)
      .mockResolvedValueOnce(
        Response.json({
          id: "invoice-a",
          documents: [
            {
              id: "original",
              kind: "ORIGINAL",
              mimeType,
              originalFilename: "Račun",
            },
          ],
        }),
      )
      .mockResolvedValueOnce(new Response("image"));
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    mount();
    const image = await screen.findByRole("img", { name: "Račun" });
    const button = screen.getByRole<HTMLButtonElement>("button", {
      name: "Natisni",
    });
    expect(button.disabled).toBe(true);
    Object.defineProperty(image, "decode", {
      value: vi.fn().mockResolvedValue(undefined),
    });
    fireEvent.load(image);
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
    expect(print).toHaveBeenCalledOnce();
  },
);

it("does not request a document if the invoice is inaccessible", async () => {
  vi.mocked(apiFetch).mockResolvedValueOnce(
    new Response(null, { status: 404 }),
  );
  mount();
  await screen.findByRole("alert");
  expect(apiFetch).toHaveBeenCalledOnce();
});
