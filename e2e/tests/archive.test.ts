import { expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { fromBufferPromise } from "yauzl";
import { pdfBytes } from "../pdf.js";
import { test, login } from "./support.js";

async function checkZip(buffer: Buffer) {
  const zip = await fromBufferPromise(buffer);
  const files = new Map<string, Buffer>();
  for await (const entry of zip.eachEntry()) {
    expect(files.has(entry.fileName)).toBe(false);
    const chunks: Buffer[] = [];
    for await (const chunk of await zip.openReadStreamPromise(entry))
      chunks.push(chunk);
    files.set(entry.fileName, Buffer.concat(chunks));
  }
  // Exact membership excludes both outside dates and the unassigned company's invoice.
  const first = "2026/01/2026-01-01_SupplierA_First.pdf";
  const last = "2026/01/2026-01-31_SupplierA_Last.pdf";
  expect([...files.keys()].sort()).toEqual([first, last, "racuni.csv"]);
  expect(files.get(first)).toEqual(await pdfBytes("First"));
  expect(files.get(last)).toEqual(await pdfBytes("Last"));
  expect(files.get("racuni.csv")?.toString("utf8").split("\r\n")).toEqual([
    "\uFEFFizdajatelj;številka računa;datum izdaje;rok plačila;znesek;IBAN;sklic;status;datum plačila",
    '"SupplierA";"First";2026-01-01;;12,30;"SI56263300012039086";;IN_REVIEW;',
    '"SupplierA";"Last";2026-01-31;;12,30;"SI56263300012039086";;IN_REVIEW;',
    "",
  ]);
}

test.use({ scenario: "05" });
test("E2E-05 Izvoz arhiva računov", async ({ page, world, session }) => {
  await login(page, world, "accountant");
  await page.goto("/invoice-archive");
  const company = page.getByRole("combobox", { name: "Stranka" });
  await company.selectOption({ label: "E2E A" });
  await expect(company.getByRole("option", { name: "E2E B" })).toHaveCount(0);
  const from = page.getByLabel("Začetni datum");
  const to = page.getByLabel("Končni datum");
  await from.fill("2026-02-01");
  await to.fill("2026-01-31");
  const submit = page.getByRole("button", { name: "Prenesi ZIP" });
  await submit.click();
  await expect(page.getByText(/Končni datum mora biti/)).toBeVisible();
  await from.fill("2026-01-01");
  const event = page.waitForEvent("download");
  await submit.click();
  const download = await event;
  expect(download.suggestedFilename()).toBe("racuni_2026-01-01_2026-01-31.zip");
  await checkZip(await readFile(await download.path()));
  for (const role of ["client", "admin"]) {
    const other = await session();
    await login(other, world, role);
    await other.goto("/invoice-archive");
    await expect(other).toHaveURL(
      role === "admin" ? /\/review$/ : /\/invoices$/,
    );
    await expect(
      other.getByRole("button", { name: "Prenesi ZIP" }),
    ).toHaveCount(0);
  }
});
