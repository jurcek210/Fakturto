// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { apiFetch } from "../auth";
import InvoiceArchivePage from "./InvoiceArchivePage";

vi.mock("../auth", () => ({ apiFetch: vi.fn() }));

const archivePath =
  "/api/clients/client-a/invoice-archive?from=2026-01-01&to=2026-01-01";
const createObjectURL = vi.fn(() => "blob:archive");
const revokeObjectURL = vi.fn();

beforeEach(() => {
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL = createObjectURL;
      static revokeObjectURL = revokeObjectURL;
    },
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function fill(response: () => Promise<Response>) {
  vi.mocked(apiFetch).mockImplementation((path) => {
    if (path === "/api/clients?page=1&includeInactive=false") {
      return Promise.resolve(
        Response.json({
          items: [{ id: "client-a", name: "Stranka A" }],
          totalPages: 1,
        }),
      );
    }
    expect(path).toBe(archivePath);
    return response();
  });
  render(<InvoiceArchivePage />);
  await screen.findByRole("option", { name: "Stranka A" });
  fireEvent.change(screen.getByLabelText("Stranka"), {
    target: { value: "client-a" },
  });
  fireEvent.change(screen.getByLabelText("Začetni datum"), {
    target: { value: "2026-01-01" },
  });
  fireEvent.change(screen.getByLabelText("Končni datum"), {
    target: { value: "2026-01-01" },
  });
}

function zipResponse(length = 22) {
  return new Response(new Uint8Array(22), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Length": String(length),
    },
  });
}

it("downloads an entire ZIP for an inclusive one-day period", async () => {
  await fill(async () => zipResponse());
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, "click")
    .mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe("racuni_2026-01-01_2026-01-01.zip");
    });
  fireEvent.click(screen.getByRole("button", { name: "Prenesi ZIP" }));
  await screen.findByText("Arhiv je pripravljen. Prenos se je začel.");
  expect(click).toHaveBeenCalledOnce();
  expect(createObjectURL).toHaveBeenCalledOnce();
});

it("blocks an inverted period before the request", async () => {
  const response = vi.fn();
  await fill(response);
  fireEvent.change(screen.getByLabelText("Končni datum"), {
    target: { value: "2025-12-31" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Prenesi ZIP" }));
  expect(screen.getByText(/Končni datum mora biti/)).toBeTruthy();
  expect(response).not.toHaveBeenCalled();
});

it.each([
  [() => new Response(null, { status: 204 }), "V izbranem obdobju ni računov."],
  [() => zipResponse(44), "Prenos ni bil dokončan. Arhiv ni bil shranjen."],
  [
    () =>
      new Response("<html/>", {
        headers: { "Content-Type": "text/html", "Content-Length": "22" },
      }),
    "Prenos ni bil dokončan. Arhiv ni bil shranjen.",
  ],
  [
    () =>
      new Response(new Uint8Array(22), {
        headers: { "Content-Type": "application/zip" },
      }),
    "Prenos ni bil dokončan. Arhiv ni bil shranjen.",
  ],
  [
    () => new Response("<html/>", { status: 502 }),
    "Arhiva ni bilo mogoče prenesti. Poskusite znova.",
  ],
])(
  "reports the result without saving an unusable response",
  async (response, message) => {
    await fill(async () => response());
    fireEvent.click(screen.getByRole("button", { name: "Prenesi ZIP" }));
    await screen.findByText(message);
    expect(createObjectURL).not.toHaveBeenCalled();
  },
);

it("blocks repeat submissions and ignores a late response after cancelling", async () => {
  let finish!: (response: Response) => void;
  const response = vi.fn(
    () =>
      new Promise<Response>((resolve) => {
        finish = resolve;
      }),
  );
  await fill(response);
  const submit = screen.getByRole("button", { name: "Prenesi ZIP" });
  fireEvent.click(submit);
  fireEvent.submit(submit.closest("form")!);
  expect(response).toHaveBeenCalledOnce();
  const signal = vi.mocked(apiFetch).mock.lastCall?.[1]?.signal;
  fireEvent.click(screen.getByRole("button", { name: "Prekliči" }));
  expect(signal?.aborted).toBe(true);
  finish(zipResponse());
  await waitFor(() =>
    expect(screen.getByText("Izvoz je preklican.")).toBeTruthy(),
  );
  expect(createObjectURL).not.toHaveBeenCalled();
});

it.each([
  [400, "", "Preverite začetni in končni datum."],
  [401, "", "Prijava je potekla. Prijavite se znova."],
  [403, "", "Izvoz arhiva je na voljo računovodji."],
  [404, "", "Stranka ni na voljo za izvoz. Osvežite seznam strank."],
  [
    422,
    "",
    "Izvoz presega dovoljeno velikost ali število zapisov. Izberite krajše obdobje.",
  ],
  [429, "", "Izvoz že poteka. Poskusite znova, ko se konča."],
  [
    500,
    "ARCHIVE_ORIGINAL_UNAVAILABLE",
    "Izvoz ni mogoč, ker izvirnik računa manjka, ni berljiv ali ni veljaven.",
  ],
  [500, "ARCHIVE_FAILED", "Arhiva ni bilo mogoče pripraviti. Poskusite znova."],
  [
    503,
    "ARCHIVE_TIMEOUT",
    "Čas za pripravo izvoza je potekel. Poskusite s krajšim obdobjem.",
  ],
  [503, "ARCHIVE_BUSY", "Izvoz trenutno ni na voljo. Poskusite znova pozneje."],
])(
  "presents the API status %s and code %s in Slovenian",
  async (status, code, message) => {
    await fill(async () => Response.json({ code }, { status }));
    fireEvent.click(screen.getByRole("button", { name: "Prenesi ZIP" }));
    expect((await screen.findByRole("alert")).textContent).toBe(message);
    expect(createObjectURL).not.toHaveBeenCalled();
  },
);

it("retries the list and retains the selected company when paging", async () => {
  vi.mocked(apiFetch)
    .mockRejectedValueOnce(new Error("Network unavailable"))
    .mockResolvedValueOnce(
      Response.json({ items: [{ id: "a", name: "Stranka A" }], totalPages: 2 }),
    )
    .mockResolvedValueOnce(
      Response.json({ items: [{ id: "b", name: "Stranka B" }], totalPages: 2 }),
    );
  render(<InvoiceArchivePage />);
  await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button", { name: "Poskusi znova" }));
  await screen.findByRole("option", { name: "Stranka A" });
  const select = screen.getByLabelText<HTMLSelectElement>("Stranka");
  fireEvent.change(select, { target: { value: "a" } });
  fireEvent.click(screen.getByRole("button", { name: "Naslednja" }));
  await screen.findByRole("option", { name: "Stranka B" });
  expect(select.value).toBe("a");
  expect(vi.mocked(apiFetch).mock.lastCall?.[0]).toBe(
    "/api/clients?page=2&includeInactive=false",
  );
});
