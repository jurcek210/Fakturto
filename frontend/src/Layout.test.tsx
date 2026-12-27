// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { useAuth, type FirmRole } from "./auth";
import Layout from "./Layout";

vi.mock("./auth", () => ({ useAuth: vi.fn() }));
afterEach(cleanup);

const cases: [FirmRole, string[]][] = [
  [null, ["Moji računi", "Naloži račun"]],
  ["ACCOUNTANT", ["V pregledu", "Za plačilo", "Izvoz arhiva", "Naloži račun"]],
  [
    "ADMIN",
    ["V pregledu", "Za plačilo", "Naloži račun", "Stranke", "Povabila"],
  ],
];

it.each(cases)(
  "shows the navigation for %s and closes the menu after navigation",
  async (firmRole, links) => {
    vi.mocked(useAuth).mockReturnValue({
      user: {
        id: "a",
        fullName: "Ana Novak",
        email: "ana@example.test",
        firmRole,
      },
      login: vi.fn(),
      logout: vi.fn(),
      loading: false,
    });
    render(
      <MemoryRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route path="*" element={<p>Vsebina</p>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    const toggle = screen.getByRole("button", { name: "Meni" });
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual(
      links,
    );
    fireEvent.keyDown(toggle, { key: "Escape" });
    expect(document.activeElement).toBe(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole("link", { name: "Naloži račun" }));
    const current = await screen.findByRole("link", { current: "page" });
    expect(current.textContent).toBe("Naloži račun");
    expect(
      screen
        .getByRole("button", { name: "Meni" })
        .getAttribute("aria-expanded"),
    ).toBe("false");
  },
);
