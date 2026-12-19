import { expect } from "@playwright/test";
import { test, login, openUpload, upload } from "./support.js";

test("E2E-03 Pregled in potrditev računa", async ({ page, world, session }) => {
  await login(page, world, "client");
  await openUpload(page);
  const { id } = await upload(page, "Review");
  const staff = await session();
  await login(staff, world, "accountant");
  const review = staff.locator(`a[href="/review/${id}"]`);
  await expect(review).toHaveText("Preglej");
  await review.click();
  await staff.getByLabel("Izdajatelj *").fill("Knjigarna");
  await staff.getByLabel("IBAN *").fill("SI56263300012039086");
  await staff.getByLabel("Rok plačila").fill("2026-03-01");
  await staff.getByLabel("Datum izdaje").fill("2026-02-01");
  await staff.getByLabel("Številka računa").fill("INV-03");
  const amount = staff.getByLabel(/Znesek \(EUR\)/);
  await amount.fill("0");
  const confirm = staff.getByRole("button", { name: "Potrdi podatke" });
  await confirm.click();
  await expect(staff.getByText("Znesek mora biti večji od 0")).toBeVisible();
  await amount.fill("32,10");
  await confirm.click();
  await expect(staff.getByText("Ni računov za pregled.")).toBeVisible();
  await expect(review).toHaveCount(0);
  await staff.goto("/payments");
  const row = staff
    .getByRole("row")
    .filter({ has: staff.locator(`a[href="/invoices/${id}/document"]`) });
  await expect(row).toContainText("Knjigarna");
  await expect(row).toContainText("32,10");
});
