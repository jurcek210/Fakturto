import { createHash } from "node:crypto";
import { pdfBytes } from "./pdf.js";
import { hash } from "../backend/node_modules/argon2/argon2.cjs";
import { prisma } from "../backend/src/db.js";
import { saveFile, storageKey } from "../backend/src/storage.js";

export async function prepareFixtures(password: string, scenario: string) {
  const passwordHash = await hash(password);
  const user = (name: string, firmRole: "ADMIN" | "ACCOUNTANT" | null) =>
    prisma.user.create({
      data: {
        email: name + "@fakturto.test",
        fullName: "E2E " + name,
        passwordHash,
        firmRole,
      },
    });
  const admin = await user("admin", "ADMIN");
  const accountant = await user("accountant", "ACCOUNTANT");
  const client = await user("client", null);
  const date = new Date("2026-01-15T12:00:00Z");
  for (const code of ["A", "B"]) {
    const company = await prisma.client.create({
      data: {
        name: "E2E " + code,
        slug: "e2e-" + code.toLowerCase(),
        taxNumber: code === "A" ? "12345679" : "87654322",
        address: "Testna ulica 1, 1000 Ljubljana",
        iban: "SI56011001000012345",
      },
    });
    const clientId = company.id;
    if (code === "A") {
      await prisma.clientMembership.create({
        data: { clientId, userId: client.id },
      });
      await prisma.accountantAssignment.create({
        data: { clientId, accountantId: accountant.id },
      });
    }
    const samples =
      scenario === "04" && code === "A"
        ? [["PAY", "2025-01-02"]]
        : scenario === "05"
          ? code === "A"
            ? [
                ["Before", "2025-12-31"],
                ["First", "2026-01-01"],
                ["Last", "2026-01-31"],
                ["After", "2026-02-01"],
              ]
            : [["Private", "2026-01-15"]]
          : [];
    for (const [number, day] of samples) {
      const bytes = await pdfBytes(number);
      const key = storageKey(company.slug, number, "pdf", date);
      await saveFile(key, bytes);
      const uploadedById = code === "A" ? client.id : admin.id;
      await prisma.invoice.create({
        data: {
          clientId,
          uploadedById,
          status: number === "PAY" ? "READY_FOR_PAYMENT" : "IN_REVIEW",
          issuerName: "Supplier" + code,
          invoiceNumber: number,
          amount: "12.30",
          issuerIban: "SI56263300012039086",
          ...(number === "PAY" && { dueDate: new Date("2025-01-15") }),
          extractionMethod: "MANUAL",
          issueDate: new Date(day),
          documents: {
            create: {
              uploadedById,
              kind: "ORIGINAL",
              storageKey: key,
              originalFilename: number + ".pdf",
              mimeType: "application/pdf",
              sizeBytes: bytes.length,
              sha256: createHash("sha256").update(bytes).digest("hex"),
            },
          },
        },
      });
    }
  }
}
