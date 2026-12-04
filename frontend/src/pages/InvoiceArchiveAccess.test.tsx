// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { AuthProvider, type FirmRole } from "../auth";
import RequireAuth from "../components/RequireAuth";
import Layout from "../Layout";
import InvoiceArchivePage from "./InvoiceArchivePage";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it.each([
  { role: "ADMIN", destination: "/review" },
  { role: null, destination: "/invoices" },
  { role: "ACCOUNTANT", destination: "/invoice-archive" },
  { role: undefined, destination: "/login" },
] satisfies { role: FirmRole | undefined; destination: string }[])(
  "restricts access and navigation after restoring a session with role $role",
  async ({ role, destination }) => {
    const fetchApi = vi.fn(async (path: string, init?: RequestInit) => {
      if (path === "/api/auth/refresh") {
        if (role === undefined) return new Response(null, { status: 401 });
        return Response.json({
          accessToken: "test-session",
          user: {
            id: "user",
            firmRole: role,
            fullName: "Uporabnik",
            email: "user@example.test",
          },
        });
      }
      expect(path).toBe("/api/clients?page=1&includeInactive=false");
      expect(new Headers(init?.headers).get("Authorization")).toBe(
        "Bearer test-session",
      );
      return Response.json({ items: [], totalPages: 0 });
    });
    vi.stubGlobal("fetch", fetchApi);
    render(
      <MemoryRouter initialEntries={["/invoice-archive"]}>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<p>/login</p>} />
            <Route
              element={
                <RequireAuth>
                  <Layout />
                </RequireAuth>
              }
            >
              <Route
                path="/invoice-archive"
                element={
                  <RequireAuth roles={["ACCOUNTANT"]}>
                    <InvoiceArchivePage />
                  </RequireAuth>
                }
              />
              <Route path="/review" element={<p>/review</p>} />
              <Route path="/invoices" element={<p>/invoices</p>} />
            </Route>
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    );
    if (role === "ACCOUNTANT") {
      await screen.findByText("Ni dodeljenih aktivnih strank.");
      expect(
        screen.getByRole("link", { name: "Izvoz arhiva" }).getAttribute("href"),
      ).toBe(destination);
      expect(fetchApi).toHaveBeenCalledTimes(2);
    } else {
      await screen.findByText(destination);
      expect(screen.queryByRole("link", { name: "Izvoz arhiva" })).toBeNull();
      expect(
        screen.queryByRole("heading", { name: "Izvoz arhiva" }),
      ).toBeNull();
      expect(fetchApi).toHaveBeenCalledOnce();
    }
  },
);
