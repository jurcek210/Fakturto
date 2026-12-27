import { expect } from "@playwright/test";
import { login, test } from "./support.js";

test.use({ scenario: "04", viewport: { width: 360, height: 800 } });

test("Mobilni meni, podatki za plačilo in pogovorno okno", async ({
  page,
  world,
}) => {
  await login(page, world, "accountant");
  const menu = page.getByRole("button", { name: "Meni" });
  await menu.click();
  await page.getByRole("link", { name: "Za plačilo" }).click();
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  const row = page.getByRole("row").filter({ hasText: "SupplierA" });
  await expect(row).toContainText("12,30 €");
  await expect(row).toContainText("SI56263300012039086");
  await row.getByRole("button", { name: "Kopiraj IBAN" }).click();
  await expect(page.getByRole("status")).toHaveText("IBAN kopiran");
  await row.getByRole("button", { name: "Označi kot plačano" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel(/Datum plačila/)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(row).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    360,
  );
});
