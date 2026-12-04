import { describe, expect, it } from "vitest";
import { archiveCsvHeader, archiveCsvRow } from "./invoiceArchiveCsv.js";

const invoice = {
  issuerName: 'Žan; "Trgovina"\r\nDruga vrstica',
  invoiceNumber: "0000123",
  issueDate: new Date("2026-03-01"),
  dueDate: null,
  amount: { toFixed: () => "-12.30" },
  issuerIban: "SI56000000000000000",
  paymentReference: "00001",
  status: "PAID",
  paidOn: new Date("2026-04-01"),
};

describe("invoice archive CSV", () => {
  it("preserves Unicode, identifiers, separators, calendar days and negative amounts", () => {
    expect(Buffer.from(archiveCsvHeader).subarray(0, 3).toString("hex")).toBe("efbbbf");
    expect(archiveCsvRow(invoice)).toBe(
      '"Žan; ""Trgovina""\r\nDruga vrstica";"0000123";2026-03-01;;-12,30;"SI56000000000000000";"00001";PAID;2026-04-01\r\n',
    );
  });

  it("gives missing fields empty cells and preserves the exact column order", () => {
    expect(archiveCsvHeader).toBe(
      "\uFEFFizdajatelj;številka računa;datum izdaje;rok plačila;znesek;IBAN;sklic;status;datum plačila\r\n",
    );
    expect(
      archiveCsvRow({
        issuerName: null,
        invoiceNumber: null,
        issueDate: null,
        dueDate: null,
        amount: null,
        issuerIban: null,
        paymentReference: null,
        status: "UPLOADED",
        paidOn: null,
      }),
    ).toBe(";;;;;;;UPLOADED;\r\n");
  });

  it.each(["=1", " +1", "-1", "@A", "\u200B＝1", "\t001", "\r\n001"])(
    "neutralizes a risky text value %j",
    (invoiceNumber) => {
      expect(archiveCsvRow({ ...invoice, issuerName: null, invoiceNumber })).toContain(
        `;"\t${invoiceNumber}";`,
      );
    },
  );
});
