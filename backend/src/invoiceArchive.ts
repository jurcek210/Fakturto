import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdtemp, readdir, rm, rmdir, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addAbortSignal, Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { ZipArchive } from "archiver";
import { z } from "zod";
import { clientScope, invoiceScope } from "./access.js";
import { prisma } from "./db.js";
import { archiveCsvHeader, archiveCsvRow, archiveDate } from "./invoiceArchiveCsv.js";
import type { AuthUser } from "./middleware/auth.js";
import { openFile } from "./storage.js";

const maxInvoices = 1_000;
const maxOriginalBytes = 100 * 1024 * 1024;
const maxCsvBytes = 4 * 1024 * 1024;
const maxDocuments = 4_000;
const maxZipBytes = maxOriginalBytes + maxCsvBytes + 4 * 1024 * 1024;
const tempPrefix = "fakturto-invoice-archive-";
const activeDirectories = new Set<string>();
const activeUsers = new Set<string>();
const extensions = new Map([
  ["application/pdf", "pdf"],
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
]);

const calendarDate = z.iso.date().refine((date) => !date.startsWith("0000-"), "Neveljaven datum");
export const archiveQuerySchema = z
  .strictObject({ from: calendarDate, to: calendarDate })
  .refine(({ from, to }) => from <= to, {
    path: ["to"],
    message: "Končni datum mora biti na začetni datum ali pozneje",
  });

const archiveErrors = {
  notFound: { status: 404, code: "CLIENT_NOT_FOUND", message: "Stranka ni najdena" },
  unauthenticated: { status: 401, code: "NOT_AUTHENTICATED", message: "Prijava ni veljavna" },
  forbidden: { status: 403, code: "FORBIDDEN", message: "Izvoz je na voljo računovodji" },
  limit: {
    status: 422,
    code: "ARCHIVE_LIMIT",
    message: "Izvoz presega dovoljeno velikost ali število zapisov. Izberite krajše obdobje.",
  },
  active: { status: 429, code: "ARCHIVE_ACTIVE", message: "Izvoz že poteka" },
  busy: { status: 503, code: "ARCHIVE_BUSY", message: "Izvoz trenutno ni na voljo" },
  timeout: { status: 503, code: "ARCHIVE_TIMEOUT", message: "Čas za pripravo izvoza je potekel" },
  original: {
    status: 500,
    code: "ARCHIVE_ORIGINAL_UNAVAILABLE",
    message: "Izvoz ni mogoč, ker izvirnik računa manjka, ni berljiv ali ni veljaven.",
  },
  failed: { status: 500, code: "ARCHIVE_FAILED", message: "Arhiva ni bilo mogoče pripraviti" },
} as const;

export class InvoiceArchiveError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(kind: keyof typeof archiveErrors) {
    const { status, code, message } = archiveErrors[kind];
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function reserveArchive(userId: string): () => void {
  if (activeUsers.has(userId)) throw new InvoiceArchiveError("active");
  if (activeUsers.size >= 2) throw new InvoiceArchiveError("busy");
  activeUsers.add(userId);
  return () => {
    activeUsers.delete(userId);
  };
}

function activeClient(clientId: string, user: AuthUser) {
  return { id: clientId, isActive: true, ...clientScope(user) };
}

export async function recheckArchiveAccess(clientId: string, user: AuthUser) {
  const current = await prisma.user.findUnique({
    where: { id: user.id },
    select: { isActive: true, firmRole: true },
  });
  if (!current?.isActive) throw new InvoiceArchiveError("unauthenticated");
  if (current.firmRole !== "ACCOUNTANT") throw new InvoiceArchiveError("forbidden");
  if (
    !(await prisma.client.findFirst({ where: activeClient(clientId, user), select: { id: true } }))
  ) {
    throw new InvoiceArchiveError("notFound");
  }
}

type ArchiveDocument = {
  id: string;
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
};

type ArchiveEntry = ArchiveDocument & { name: string };

function safeNamePart(value: string | null, fallback: string): string {
  const safe = (value ?? "")
    .normalize("NFC")
    .replace(/[<>:"/\\|?*\p{Cc}\p{Cf}]/gu, "_")
    .trim()
    .replace(/[. ]+$/, "");
  let result = "";
  let bytes = 0;
  for (const character of safe) {
    bytes += Buffer.byteLength(character);
    if (bytes > 84) break;
    result += character;
  }
  return result.replace(/[. ]+$/, "") || fallback;
}

export function archiveEntryName(
  date: string,
  issuer: string | null,
  number: string | null,
  extension: string,
  documentId: string,
  usedNames: Set<string>,
): string {
  const directory = `${date.slice(0, 4)}/${date.slice(5, 7)}`;
  const stem = `${date}_${safeNamePart(issuer, "neznan-izdajatelj")}_${safeNamePart(number, "brez-stevilke")}`;
  const base = `${directory}/${stem}`;
  let name = `${base}.${extension}`;
  let duplicate = 0;
  while (usedNames.has(name.toLowerCase().normalize("NFC"))) {
    name = `${base}_${documentId}${duplicate ? `_${duplicate}` : ""}.${extension}`;
    duplicate++;
  }
  usedNames.add(name.toLowerCase().normalize("NFC"));
  return name;
}

async function selectArchive(
  clientId: string,
  user: AuthUser,
  dates: z.infer<typeof archiveQuerySchema>,
  signal: AbortSignal,
) {
  return prisma.$transaction(
    async (tx) => {
      if (
        !(await tx.client.findFirst({ where: activeClient(clientId, user), select: { id: true } }))
      ) {
        throw new InvoiceArchiveError("notFound");
      }
      signal.throwIfAborted();
      const invoices = await tx.invoice.findMany({
        where: {
          AND: [
            invoiceScope(user),
            {
              clientId,
              client: { isActive: true },
              issueDate: { gte: new Date(dates.from), lte: new Date(dates.to) },
            },
          ],
        },
        orderBy: [{ issueDate: "asc" }, { id: "asc" }],
        take: maxInvoices + 1,
        select: {
          id: true,
          issuerName: true,
          invoiceNumber: true,
          issueDate: true,
          dueDate: true,
          amount: true,
          issuerIban: true,
          paymentReference: true,
          status: true,
          paidOn: true,
        },
      });
      if (!invoices.length) return null;
      if (invoices.length > maxInvoices) throw new InvoiceArchiveError("limit");

      const entries: ArchiveEntry[] = [];
      const documentsByInvoice = new Map<string, ArchiveDocument[]>();
      let originalBytes = 0;
      let documentCount = 0;
      let cursor: string | undefined;
      const pageSize = 200;
      const invoiceIds = invoices.map(({ id }) => id);
      for (;;) {
        signal.throwIfAborted();
        const documents = await tx.document.findMany({
          where: { kind: "ORIGINAL", invoiceId: { in: invoiceIds } },
          orderBy: { id: "asc" },
          take: pageSize,
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
          select: {
            id: true,
            invoiceId: true,
            storageKey: true,
            mimeType: true,
            sizeBytes: true,
            sha256: true,
          },
        });
        for (const doc of documents) {
          if (doc.sizeBytes <= 0) throw new InvoiceArchiveError("original");
          originalBytes += doc.sizeBytes;
          documentCount++;
          if (originalBytes > maxOriginalBytes || documentCount > maxDocuments) {
            throw new InvoiceArchiveError("limit");
          }
          const group = documentsByInvoice.get(doc.invoiceId);
          if (group) group.push(doc);
          else documentsByInvoice.set(doc.invoiceId, [doc]);
        }
        if (documents.length < pageSize) break;
        cursor = documents[documents.length - 1].id;
      }

      const usedNames = new Set<string>();
      const csv = [archiveCsvHeader];
      let csvBytes = Buffer.byteLength(archiveCsvHeader);
      for (const invoice of invoices) {
        signal.throwIfAborted();
        const documents = documentsByInvoice.get(invoice.id);
        if (!invoice.issueDate || !documents?.length) throw new InvoiceArchiveError("original");
        const date = archiveDate(invoice.issueDate);
        for (const doc of documents) {
          const extension = extensions.get(doc.mimeType);
          if (!extension) throw new InvoiceArchiveError("original");
          const name = archiveEntryName(
            date,
            invoice.issuerName,
            invoice.invoiceNumber,
            extension,
            doc.id,
            usedNames,
          );
          entries.push({ ...doc, name });
        }
        const row = archiveCsvRow(invoice);
        csvBytes += Buffer.byteLength(row);
        if (csvBytes > maxCsvBytes) throw new InvoiceArchiveError("limit");
        csv.push(row);
      }
      return { entries, csv: csv.join("") };
    },
    { isolationLevel: "RepeatableRead", timeout: 15_000 },
  );
}

async function removeArchive(directory: string) {
  await rm(join(directory, "archive.zip"), { force: true });
  await rmdir(directory);
}

let lastSweep = 0;
async function sweepArchives() {
  const now = Date.now();
  if (now - lastSweep < 60 * 60 * 1_000) return;
  lastSweep = now;
  const root = tmpdir();
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith(tempPrefix)) continue;
    const directory = join(root, entry.name);
    if (activeDirectories.has(directory)) continue;
    try {
      if (now - (await stat(directory)).mtimeMs > 24 * 60 * 60 * 1_000) {
        await removeArchive(directory);
      }
    } catch {
      // Another process may already have removed this directory.
    }
  }
}

async function* verifiedOriginal(
  doc: ArchiveDocument,
  signal: AbortSignal,
  count: (size: number) => void,
) {
  try {
    const hash = createHash("sha256");
    let bytes = 0;
    for await (const chunk of addAbortSignal(signal, openFile(doc.storageKey))) {
      const data = chunk as Buffer;
      bytes += data.length;
      count(data.length);
      if (bytes > doc.sizeBytes) throw new InvoiceArchiveError("original");
      hash.update(data);
      yield data;
    }
    if (bytes !== doc.sizeBytes || hash.digest("hex") !== doc.sha256) {
      throw new InvoiceArchiveError("original");
    }
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof InvoiceArchiveError) throw error;
    throw new InvoiceArchiveError("original");
  }
}

async function writeArchive(
  path: string,
  entries: ArchiveEntry[],
  csv: string,
  signal: AbortSignal,
) {
  const controller = new AbortController();
  const work = AbortSignal.any([signal, controller.signal]);
  const archive = new ZipArchive({ store: true });
  archive.on("warning", (error) => archive.destroy(error));
  let total = 0;
  let outputBytes = 0;
  let written = 0;
  archive.on("entry", () => written++);
  const output = pipeline(
    archive,
    async function* (source: AsyncIterable<Buffer>) {
      for await (const chunk of source) {
        outputBytes += chunk.length;
        if (outputBytes > maxZipBytes) throw new InvoiceArchiveError("limit");
        yield chunk;
      }
    },
    createWriteStream(path, { flags: "wx", mode: 0o600 }),
    { signal: work },
  ).catch((error: unknown) => {
    controller.abort(error);
  });

  try {
    for (const entry of entries) {
      work.throwIfAborted();
      const source = Readable.from(
        verifiedOriginal(entry, work, (size) => {
          total += size;
          if (total > maxOriginalBytes) throw new InvoiceArchiveError("limit");
        }),
      );
      await new Promise<void>((resolve, reject) => {
        const cleanup = () => {
          archive.off("entry", complete);
          work.removeEventListener("abort", abort);
        };
        const complete = () => {
          cleanup();
          resolve();
        };
        const abort = () => {
          cleanup();
          source.destroy();
          reject(work.reason);
        };
        source.once("error", (error) => controller.abort(error));
        work.addEventListener("abort", abort, { once: true });
        archive.once("entry", complete);
        archive.append(source, { name: entry.name });
      });
    }
    archive.append(csv, { name: "racuni.csv" });
    // The output pipeline also settles if finalization is interrupted.
    const finalization = archive.finalize();
    await Promise.race([finalization, output]);
    work.throwIfAborted();
    await finalization;
    await output;
    work.throwIfAborted();
    if (written !== entries.length + 1) throw new InvoiceArchiveError("failed");
  } finally {
    archive.destroy();
    await output;
  }
}

export async function prepareInvoiceArchive(
  clientId: string,
  user: AuthUser,
  dates: z.infer<typeof archiveQuerySchema>,
  signal: AbortSignal,
) {
  const data = await selectArchive(clientId, user, dates, signal);
  signal.throwIfAborted();
  if (!data) return null;
  let directory: string;
  try {
    await sweepArchives();
    signal.throwIfAborted();
    directory = await mkdtemp(join(tmpdir(), tempPrefix));
  } catch {
    signal.throwIfAborted();
    throw new InvoiceArchiveError("busy");
  }
  activeDirectories.add(directory);
  const cleanup = async () => {
    try {
      await removeArchive(directory);
    } catch {
      console.error("Invoice archive temporary cleanup failed");
    } finally {
      activeDirectories.delete(directory);
    }
  };
  const path = join(directory, "archive.zip");
  try {
    await writeArchive(path, data.entries, data.csv, signal);
    return { path, cleanup };
  } catch (error) {
    await cleanup();
    signal.throwIfAborted();
    if (error instanceof InvoiceArchiveError) throw error;
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      ["ENOSPC", "EACCES", "EROFS", "EDQUOT"].includes(String(error.code))
    ) {
      throw new InvoiceArchiveError("busy");
    }
    throw new InvoiceArchiveError("failed");
  }
}
