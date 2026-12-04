export type ArchiveCsvInvoice = {
  issuerName: string | null;
  invoiceNumber: string | null;
  issueDate: Date | null;
  dueDate: Date | null;
  amount: { toFixed(decimalPlaces: number): string } | null;
  issuerIban: string | null;
  paymentReference: string | null;
  status: string;
  paidOn: Date | null;
};

export const archiveCsvHeader =
  "\uFEFFizdajatelj;številka računa;datum izdaje;rok plačila;znesek;IBAN;sklic;status;datum plačila\r\n";

export function archiveDate(date: Date): string {
  return date.toISOString().split("T")[0];
}

function csvText(value: string | null): string {
  if (!value) return "";
  // Identify both a leading control character and a formula after whitespace or controls.
  const first = value.codePointAt(0)!;
  const formula = /^[=+@＝＋－＠-]/u.test(value.replace(/^[\s\p{Cc}\p{Cf}]+/u, ""));
  const prefix = first < 32 || (first >= 127 && first <= 159) || formula ? "\t" : "";
  return `"${prefix}${value.replaceAll('"', '""')}"`;
}

export function archiveCsvRow(invoice: ArchiveCsvInvoice): string {
  return (
    [
      csvText(invoice.issuerName),
      csvText(invoice.invoiceNumber),
      invoice.issueDate ? archiveDate(invoice.issueDate) : "",
      invoice.dueDate ? archiveDate(invoice.dueDate) : "",
      invoice.amount?.toFixed(2).replace(".", ",") ?? "",
      csvText(invoice.issuerIban),
      csvText(invoice.paymentReference),
      invoice.status,
      invoice.paidOn ? archiveDate(invoice.paidOn) : "",
    ].join(";") + "\r\n"
  );
}
