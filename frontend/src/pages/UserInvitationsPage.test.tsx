// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { apiFetch } from "../auth";
import UserInvitationsPage from "./UserInvitationsPage";

vi.mock("../auth", () => ({ apiFetch: vi.fn() }));

const pending = {
  userId: "pending",
  fullName: "Ana Novak",
  email: "ana@example.test",
  expiresAt: "2020-01-01T10:00:00.000Z",
};
const initialPath = `/register#token=${"a".repeat(43)}`;
const renewedPath = `/register#token=${"b".repeat(43)}`;
const issuePath = "/api/users/invitations";
const reissuePath = "/api/users/pending/invitations/reissue";

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  Reflect.deleteProperty(navigator, "clipboard");
});

function mockApi(issueStatus = 201) {
  vi.mocked(apiFetch).mockImplementation(async (url) => {
    const { pathname, searchParams } = new URL(url, window.location.origin);
    const page = Number(searchParams.get("page"));
    if (pathname === "/api/clients") {
      expect(searchParams.get("includeInactive")).toBe("false");
      if (searchParams.get("search") === "ni zadetkov") {
        return Response.json({ items: [], page, totalPages: 0 });
      }
      const name = page === 1 ? "Podjetje A" : "Podjetje B";
      return Response.json({
        items: [{ id: String(page), name, taxNumber: "12345678" }],
        page,
        totalPages: 2,
      });
    }
    if (url === reissuePath)
      return Response.json({ registrationPath: renewedPath });
    if (url === issuePath) {
      return Response.json(
        { registrationPath: initialPath },
        { status: issueStatus },
      );
    }
    return Response.json({ items: [pending], page: 1, totalPages: 1 });
  });
}

function fillIdentity() {
  fireEvent.change(screen.getByLabelText("Ime"), { target: { value: "Ana" } });
  fireEvent.change(screen.getByLabelText("Priimek"), {
    target: { value: "Novak" },
  });
  fireEvent.change(screen.getByLabelText("E-pošta"), {
    target: { value: "ANA@example.test" },
  });
}

it("preserves company selection across pages and exposes only the fresh link for manual delivery", async () => {
  mockApi();
  const writeText = vi
    .fn()
    .mockRejectedValue(new Error("Clipboard unavailable"));
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
  render(<UserInvitationsPage />);
  fillIdentity();
  fireEvent.click(await screen.findByRole("checkbox", { name: /Podjetje A/ }));
  fireEvent.click(screen.getByRole("button", { name: /Naprej/ }));
  fireEvent.click(await screen.findByRole("checkbox", { name: /Podjetje B/ }));
  fireEvent.change(screen.getByRole("searchbox"), {
    target: { value: "ni zadetkov" },
  });
  await screen.findByText("Ni zadetkov.");
  expect(apiFetch).toHaveBeenCalledWith(
    "/api/clients?search=ni+zadetkov&page=1&includeInactive=false",
    expect.anything(),
  );
  fireEvent.click(screen.getByRole("button", { name: "Izdaj povabilo" }));
  const link = (await screen.findByLabelText(
    /Registracijska povezava za ročno/,
  )) as HTMLInputElement;
  expect(link.value).toBe(window.location.origin + initialPath);
  expect(localStorage.length).toBe(0);
  expect(sessionStorage.length).toBe(0);
  expect(apiFetch).toHaveBeenCalledWith(
    issuePath,
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({
        fullName: "Ana Novak",
        email: "ana@example.test",
        clientIds: ["1", "2"],
      }),
    }),
  );
  const row = await screen.findByRole("row", { name: /Ana Novak/ });
  expect(row.querySelector("time")?.dateTime).toBe(pending.expiresAt);
  fireEvent.click(screen.getByRole("button", { name: "Kopiraj povezavo" }));
  await screen.findByText(/Kopirajte jo ročno/);
  expect(link.selectionStart).toBe(0);
  expect(link.selectionEnd).toBe(link.value.length);

  writeText.mockResolvedValueOnce(undefined);
  fireEvent.click(
    screen.getByRole("button", { name: /Ponovno izdaj povabilo za/ }),
  );
  await waitFor(() => {
    expect(
      (
        screen.getByLabelText(
          /Registracijska povezava za ročno/,
        ) as HTMLInputElement
      ).value,
    ).toBe(window.location.origin + renewedPath);
  });
  fireEvent.click(screen.getByRole("button", { name: "Kopiraj povezavo" }));
  await screen.findByText("Povezava je kopirana.");
  expect(writeText).toHaveBeenLastCalledWith(
    window.location.origin + renewedPath,
  );
});

it("requires an active company and marks a duplicate email returned by the API", async () => {
  mockApi(409);
  render(<UserInvitationsPage />);
  fillIdentity();
  fireEvent.click(screen.getByRole("button", { name: "Izdaj povabilo" }));
  expect(screen.getByText("Izberite vsaj eno aktivno podjetje")).toBeTruthy();
  expect(
    vi.mocked(apiFetch).mock.calls.some(([url]) => url === issuePath),
  ).toBe(false);
  fireEvent.click(await screen.findByRole("checkbox", { name: /Podjetje A/ }));
  fireEvent.click(screen.getByRole("button", { name: "Izdaj povabilo" }));
  await screen.findByText("Uporabnik s tem e-poštnim naslovom že obstaja");
  expect(screen.getByLabelText("E-pošta").getAttribute("aria-invalid")).toBe(
    "true",
  );
});
