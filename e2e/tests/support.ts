import { fork } from "node:child_process";
import { once } from "node:events";
import { test as base, expect, type Page } from "@playwright/test";
import { pdfBytes } from "../pdf.js";

type World = { origin: string; password: string };
export const test = base.extend<{
  world: World;
  scenario: "empty" | "04" | "05";
  session: () => Promise<Page>;
}>({
  scenario: ["empty", { option: true }],
  world: [
    async ({ scenario }, use) => {
      const server = fork("run.ts", [scenario], {
        execArgv: ["--import", "../backend/node_modules/tsx/dist/loader.mjs"],
      });
      const exit = once(server, "exit");
      try {
        const [world] = await Promise.race([
          once(server, "message"),
          exit.then(([code]) => {
            throw new Error("Zagon okolja ni uspel (" + code + ")");
          }),
        ]);
        await use(world);
      } finally {
        if (server.connected) server.disconnect();
        const [code] = await exit;
        expect(code, "Ustavitev okolja").toBe(0);
      }
    },
    { timeout: 120_000 },
  ],
  baseURL: async ({ world }, use) => use(world.origin),
  session: async ({ browser, world }, use) => {
    const pages: Page[] = [];
    await use(async () => {
      const page = await browser.newPage({ baseURL: world.origin });
      pages.push(page);
      return page;
    });
    for (const page of pages) await page.context().close();
  },
});

export async function login(page: Page, world: World, name: string) {
  await page.goto("/login");
  await page.getByPlaceholder("E-pošta").fill(name + "@fakturto.test");
  await page.getByPlaceholder("Geslo").fill(world.password);
  await page.getByRole("button", { name: "Prijava" }).click();
  await expect(page).toHaveURL(
    ["admin", "accountant"].includes(name) ? /\/review$/ : /\/invoices$/,
  );
}

export async function openUpload(page: Page) {
  await page.goto("/upload");
  await expect(page.getByText("Podjetje: E2E A")).toBeVisible();
  return page.getByLabel(/Izberi PDF/);
}

export async function upload(page: Page, label: string) {
  const bytes = await pdfBytes(label);
  const response = page.waitForResponse(
    (r) => r.request().method() === "POST" && r.url().endsWith("/api/invoices"),
  );
  await page.getByLabel(/Izberi PDF/).setInputFiles({
    name: label + ".pdf",
    mimeType: "application/pdf",
    buffer: bytes,
  });
  const result = await response;
  expect(result.status()).toBe(201);
  const invoice = await result.json();
  expect(invoice.status).toBe("IN_REVIEW");
  await expect(page).toHaveURL(/\/invoices$/);
  return { id: invoice.id as string, bytes };
}
