// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { BrowserRouter, Route, Routes } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import RegisterPage from "./RegisterPage";

const token = "a".repeat(43);
function openRegister(hash = `#token=${token}`) {
  window.history.replaceState(null, "", `/register?lang=sl${hash}`);
  render(
    <StrictMode>
      <BrowserRouter>
        <Routes>
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/login" element={<h1>Prijava</h1>} />
        </Routes>
      </BrowserRouter>
    </StrictMode>,
  );
}

function fillForm(password = " 12345678 ") {
  for (const [label, value] of [
    ["Ime", " Ana "],
    ["Priimek", " Novak "],
    ["E-pošta", "ANA@example.test"],
    ["Geslo", password],
    ["Ponovitev gesla", password],
  ]) {
    fireEvent.change(screen.getByLabelText(label, { exact: true }), {
      target: { value },
    });
  }
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("removes the fragment, submits credentials-free and replaces the URL with login", async () => {
  const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", fetch);
  openRegister();
  expect(
    window.location.pathname + window.location.search + window.location.hash,
  ).toBe("/register?lang=sl");
  fillForm();
  fireEvent.click(screen.getByRole("button", { name: "Aktiviraj račun" }));
  await screen.findByRole("heading", { name: "Prijava" });
  expect(window.location.pathname).toBe("/login");
  expect(fetch).toHaveBeenCalledExactlyOnceWith(
    "/api/auth/register",
    expect.objectContaining({
      method: "POST",
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      body: JSON.stringify({
        fullName: "Ana Novak",
        email: "ana@example.test",
        token,
        password: " 12345678 ",
        passwordConfirmation: " 12345678 ",
      }),
    }),
  );
});

it("associates a validation error with the field before submitting", () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  openRegister();
  fillForm("prekratko");
  fireEvent.click(screen.getByRole("button", { name: "Aktiviraj račun" }));
  const password = screen.getByLabelText("Geslo");
  expect(password.getAttribute("aria-invalid")).toBe("true");
  expect(
    document.getElementById(password.getAttribute("aria-describedby")!)
      ?.textContent,
  ).toMatch(/od 10 do 128/);
  expect(fetch).not.toHaveBeenCalled();
});

it("shows a generic error without resubmitting when the browser rejects a redirect", async () => {
  const fetch = vi.fn().mockRejectedValue(new TypeError("Redirect refused"));
  vi.stubGlobal("fetch", fetch);
  openRegister();
  fillForm();
  fireEvent.submit(screen.getByRole("button", { name: /Aktiviraj/ }).closest("form")!);
  expect((await screen.findByRole("alert")).textContent).toMatch(/trenutno ni na voljo/);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(window.location.pathname).toBe("/register");
});

it.each([
  [400, "Povabilo ni veljavno. Obrnite se na administratorja."],
  [429, "Preveč zahtev. Poskusite znova čez nekaj časa."],
  [503, "Registracija trenutno ni na voljo. Poskusite znova pozneje."],
])(
  "explains a %s response and keeps the registration page open",
  async (status, message) => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(Response.json({ error: "API error" }, { status })),
    );
    openRegister();
    fillForm();
    fireEvent.click(screen.getByRole("button", { name: "Aktiviraj račun" }));
    expect((await screen.findByRole("alert")).textContent).toBe(message);
    expect(window.location.pathname).toBe("/register");
  },
);

it("reports a missing invitation without showing the form", () => {
  openRegister("#token=invalid");
  expect(window.location.hash).toBe("");
  expect(screen.getByRole("alert").textContent).toMatch(/Povabilo ni veljavno/);
  expect(screen.queryByRole("button", { name: "Aktiviraj račun" })).toBeNull();
});

it("maps server validation details to the corresponding field in Slovenian", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      Response.json({ details: { email: ["Invalid email"] } }, { status: 400 }),
    ),
  );
  openRegister();
  fillForm();
  fireEvent.click(screen.getByRole("button", { name: "Aktiviraj račun" }));
  expect((await screen.findByRole("alert")).textContent).toBe(
    "Preverite označena polja.",
  );
  const email = screen.getByLabelText("E-pošta");
  expect(
    document.getElementById(email.getAttribute("aria-describedby")!)
      ?.textContent,
  ).toBe("Vnesite veljaven e-poštni naslov");
});
