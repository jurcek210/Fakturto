import { PDFDocument } from "pdf-lib";

export async function pdfBytes(label: string) {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  pdf.addPage().drawText("Fakturto E2E - " + label, { x: 50, y: 700 });
  return Buffer.from(await pdf.save());
}
