import { expect } from "@playwright/test";
import { test, login } from "./support.js";
import { pdfBytes } from "../pdf.js";

test.use({ scenario: "04" });
test("E2E-04 Evidentiranje plačila", async ({ page, world, session }) => {
  await login(page, world, "accountant");
  await page.goto("/payments");
  const row = page.getByRole("row").filter({ hasText: "SupplierA" });
  await row.getByRole("button", { name: "Označi kot plačano" }).click();
  const dialog = page.getByRole("dialog");
  const date = dialog.getByLabel(/Datum plačila/);
  const confirm = dialog.getByRole("button", { name: "Potrdi plačilo" });
  await date.fill("2099-12-31");
  await confirm.click();
  await expect(dialog.locator('input[type="date"]:out-of-range')).toBeVisible();
  await expect(dialog).toBeVisible();
  await date.fill("2025-01-10");
  await dialog.getByLabel(/Potrdilo banke/).setInputFiles({
    name: "potrdilo.pdf",
    mimeType: "application/pdf",
    buffer: await pdfBytes("Potrdilo PAY"),
  });
  const result = page.waitForResponse((r) => r.url().endsWith("/mark-paid"));
  await confirm.click();
  const paid = await (await result).json();
  expect(paid).toMatchObject({
    status: "PAID",
    paidOn: expect.stringMatching(/^2025-01-10/),
  });
  await expect(page.getByText("Ni računov za plačilo.")).toBeVisible();
  const user = await session();
  await login(user, world, "client");
  const invoice = user
    .getByRole("row")
    .filter({ has: user.locator(`a[href="/invoices/${paid.id}/document"]`) });
  await expect(invoice).toContainText("Plačan dne 10. 1. 2025");
  await user.reload();
  await expect(invoice).toContainText("Plačan dne 10. 1. 2025");
});
