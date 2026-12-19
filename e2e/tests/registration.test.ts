import { expect, type Page } from "@playwright/test";
import { test, login } from "./support.js";

async function identity(page: Page) {
  await page.getByLabel("Ime", { exact: true }).fill("Ana");
  await page.getByLabel("Priimek", { exact: true }).fill("Novak");
  await page.getByLabel("E-pošta", { exact: true }).fill("ana@fakturto.test");
}

test("E2E-01 Registracija prek povabila", async ({ page, world, session }) => {
  await login(page, world, "admin");
  await page.goto("/clients");
  await page.getByRole("button", { name: /Nova stranka/ }).click();
  await page.getByPlaceholder("Naziv", { exact: true }).fill("Nova družba");
  await page.getByPlaceholder(/Davčna številka/).fill("45678912");
  await page.getByPlaceholder("Naslov").fill("Testna cesta 3, Ljubljana");
  await page.getByPlaceholder(/IBAN/).fill("SI56263300012039086");
  await page.getByRole("button", { name: "Shrani" }).click();
  await expect(
    page.getByRole("row").filter({ hasText: "Nova družba" }),
  ).toContainText("Aktivna");

  await page.goto("/users/invitations");
  await identity(page);
  await page.getByRole("checkbox", { name: /Nova družba/ }).check();
  await page.getByRole("button", { name: "Izdaj povabilo" }).click();
  const link = await page.getByLabel(/Registracijska povezava za/).inputValue();
  const user = await session();
  async function activate() {
    await user.goto(link);
    await identity(user);
    await user.getByLabel("Geslo", { exact: true }).fill(world.password);
    await user.getByLabel("Ponovitev gesla").fill(world.password);
    await user.getByRole("button", { name: "Aktiviraj račun" }).click();
  }
  await activate();
  await expect(user).toHaveURL(/\/login$/);
  await login(user, world, "ana");
  await user.goto("/upload");
  await expect(user.getByText("Podjetje: Nova družba")).toBeVisible();
  await user.getByRole("button", { name: "Odjava" }).click();
  await expect(user).toHaveURL(/\/login$/);
  await activate();
  await expect(user.getByRole("alert")).toContainText("Povabilo ni veljavno");
});
