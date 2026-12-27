import { describe, expect, it } from "vitest";
import { formatAmount } from "./invoices";

describe("formatAmount", () => {
  it.each([0, "0", "0.0", "0.00"])("prikaže %s kot 0,00 €", (amount) => {
    expect(formatAmount(amount)).toBe("0,00 €");
  });

  it.each([
    [1, "1,00 €"],
    ["0.01", "0,01 €"],
    ["1240.5", "1.240,50 €"],
    ["1234567.89", "1.234.567,89 €"],
  ] as const)("oblikuje %s kot %s", (amount, expected) => {
    expect(formatAmount(amount)).toBe(expected);
  });

  it("upošteva podano valuto tudi pri ničelnem znesku", () => {
    expect(formatAmount(0, "USD")).toBe("0,00 USD");
  });

  it("manjkajoči znesek prikaže s črtico", () => {
    expect(formatAmount(null)).toBe("–");
  });
});
