import { expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { test, login, openUpload, upload } from "./support.js";

test("E2E-02 Nalaganje računa", async ({ page, world }) => {
  await login(page, world, "client");
  const input = await openUpload(page);
  await input.setInputFiles({
    name: "test.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("txt"),
  });
  await expect(
    page.getByText("Podprte so datoteke PDF, JPG in PNG do 10 MB"),
  ).toBeVisible();
  const { id, bytes } = await upload(page, "Upload");
  const link = page.locator(`a[href="/invoices/${id}/document"]`);
  const row = page.getByRole("row").filter({ has: link });
  await expect(row).toContainText("V obdelavi");
  await link.click();
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Shrani PDF" }).click();
  expect(await readFile(await (await download).path())).toEqual(bytes);
  await page.goBack();
  await expect(row).toBeVisible();
  await page.reload();
  await expect(row).toContainText("NAMERNI PADEC E2E-02");
});
