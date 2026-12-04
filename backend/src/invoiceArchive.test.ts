import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtemp, open, readFile, stat } from "node:fs/promises";
import { get, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { PassThrough, Readable } from "node:stream";
import { ZipArchive } from "archiver";
import express from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fromBufferPromise } from "yauzl";

const mocks = vi.hoisted(() => ({
  findClient: vi.fn(),
  findInvoices: vi.fn(),
  findDocuments: vi.fn(),
  openFile: vi.fn(),
  findUser: vi.fn(),
}));

vi.mock("./db.js", () => ({
  prisma: {
    user: { findUnique: mocks.findUser },
    client: { findFirst: mocks.findClient },
    $transaction: (callback: (tx: unknown) => unknown) =>
      callback({
        client: { findFirst: mocks.findClient },
        invoice: { findMany: mocks.findInvoices },
        document: { findMany: mocks.findDocuments },
      }),
  },
}));
vi.mock("./storage.js", () => ({ openFile: mocks.openFile }));
vi.mock("./middleware/auth.js", () => ({
  currentUser: () => ({ id: "accountant", role: "ACCOUNTANT" }),
}));
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return { ...actual, mkdtemp: vi.fn(actual.mkdtemp), open: vi.fn(actual.open) };
});

import {
  archiveEntryName,
  archiveQuerySchema,
  prepareInvoiceArchive,
  reserveArchive,
} from "./invoiceArchive.js";
import { downloadInvoiceArchive } from "./routes/invoiceArchive.js";

const dates = { from: "2026-02-01", to: "2026-02-28" };
const user = { id: "accountant", role: "ACCOUNTANT" } as const;
const original = Buffer.from("%PDF-test");
const document = {
  id: "doc",
  invoiceId: "invoice",
  storageKey: "files/test.pdf",
  mimeType: "application/pdf",
  sizeBytes: original.length,
  sha256: createHash("sha256").update(original).digest("hex"),
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.findUser.mockResolvedValue({ isActive: true, firmRole: "ACCOUNTANT" });
  mocks.findClient.mockResolvedValue({ id: "client" });
  mocks.findInvoices.mockResolvedValue([
    {
      id: "invoice",
      issuerName: "Žan",
      invoiceNumber: "012",
      issueDate: new Date(dates.to),
      status: "IN_REVIEW",
    },
  ]);
  mocks.findDocuments.mockResolvedValue([document]);
  mocks.openFile.mockImplementation(() => Readable.from([original]));
});

afterEach(() => vi.restoreAllMocks());

describe("invoice archive validation and limits", () => {
  it("accepts a single calendar day, including February 29 in a leap year", () => {
    expect(archiveQuerySchema.safeParse({ from: "2024-02-29", to: "2024-02-29" }).success).toBe(
      true,
    );
  });

  it.each([
    { from: "2026-02-29", to: dates.to },
    { from: dates.to, to: dates.from },
    { from: [dates.from, dates.from], to: dates.to },
    { ...dates, extra: "1" },
    { from: "1900-02-29", to: "1900-03-01" },
    { from: "0000-01-01", to: dates.to },
  ])("rejects an invalid query %j", (query) => {
    expect(archiveQuerySchema.safeParse(query).success).toBe(false);
  });

  it("uses safe, distinct paths after case folding and truncation", () => {
    const used = new Set<string>();
    const issuer = `..\\${"Ž".repeat(150)}`;
    const first = archiveEntryName(dates.to, issuer, "../račun", "pdf", "first", used);
    const second = archiveEntryName(
      dates.to,
      issuer.toLowerCase(),
      "../račun",
      "pdf",
      "second",
      used,
    );
    expect(first.split("/")).toHaveLength(3);
    expect(first).not.toContain("\\");
    expect(second).toMatch(/_second\.pdf$/);
  });

  it("normalizes equivalent Unicode and handles unusable name parts", () => {
    const used = new Set<string>();
    const first = archiveEntryName(dates.to, "Z\u030Can", 'a:*?<>|"', "png", "first", used);
    expect(first).toBe("2026/02/2026-02-28_Žan_a_______.png");
    expect(archiveEntryName(dates.to, "Žan", 'a:*?<>|"', "png", "second", used)).toMatch(
      /_second\.png$/,
    );
    expect(archiveEntryName(dates.to, null, " . ", "jpg", "third", used)).toBe(
      "2026/02/2026-02-28_neznan-izdajatelj_brez-stevilke.jpg",
    );
  });

  it("limits a user and the server, and allows a retry after release", () => {
    const first = reserveArchive("first");
    const second = reserveArchive("second");
    try {
      expect(() => reserveArchive("first")).toThrow(expect.objectContaining({ status: 429 }));
      expect(() => reserveArchive("third")).toThrow(expect.objectContaining({ status: 503 }));
    } finally {
      first();
      second();
    }
    reserveArchive("first")();
  });
});

describe("invoice archive preparation", () => {
  const prepare = (signal = new AbortController().signal) =>
    prepareInvoiceArchive("client", user, dates, signal);

  it("returns a finalized ZIP with the original and CSV, and cleans up", async () => {
    const result = await prepare();
    expect(result).not.toBeNull();
    const { path, cleanup } = result!;
    try {
      const zip = await fromBufferPromise(await readFile(path));
      const contents = new Map<string, Buffer>();
      for await (const entry of zip.eachEntry()) {
        const stream = await zip.openReadStreamPromise(entry);
        const chunks: Buffer[] = [];
        for await (const chunk of stream) chunks.push(chunk as Buffer);
        contents.set(entry.fileName, Buffer.concat(chunks));
      }
      expect([...contents.keys()]).toEqual(["2026/02/2026-02-28_Žan_012.pdf", "racuni.csv"]);
      expect(contents.get("2026/02/2026-02-28_Žan_012.pdf")).toEqual(original);
      expect(contents.get("racuni.csv")?.toString()).toContain('"Žan";"012";2026-02-28');
    } finally {
      await cleanup();
    }
    await expect(stat(path)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("distinguishes an empty archive from an unavailable original", async () => {
    mocks.findInvoices.mockResolvedValueOnce([]);
    await expect(prepare()).resolves.toBeNull();
    mocks.findDocuments.mockResolvedValueOnce([]);
    await expect(prepare()).rejects.toMatchObject({ code: "ARCHIVE_ORIGINAL_UNAVAILABLE" });
  });

  it("rejects a broken source even after it has produced bytes", async () => {
    mocks.openFile.mockImplementationOnce(() =>
      Readable.from(
        (function* () {
          yield original;
          throw new Error("Read failed");
        })(),
      ),
    );
    await expect(prepare()).rejects.toMatchObject({ code: "ARCHIVE_ORIGINAL_UNAVAILABLE" });
  });

  it("rejects a changed original and an oversized selection", async () => {
    mocks.findDocuments.mockResolvedValueOnce([{ ...document, sha256: "0".repeat(64) }]);
    await expect(prepare()).rejects.toMatchObject({ code: "ARCHIVE_ORIGINAL_UNAVAILABLE" });
    mocks.findDocuments.mockResolvedValueOnce([{ ...document, sizeBytes: 100 * 1024 * 1024 + 1 }]);
    await expect(prepare()).rejects.toMatchObject({ status: 422 });
  });

  it("rejects 1001 invoices before selecting documents", async () => {
    mocks.findInvoices.mockResolvedValueOnce(
      Array.from({ length: 1001 }, () => ({ id: "invoice" })),
    );
    await expect(prepare()).rejects.toMatchObject({ status: 422 });
    expect(mocks.findInvoices).toHaveBeenCalledWith(expect.objectContaining({ take: 1001 }));
    expect(mocks.findDocuments).not.toHaveBeenCalled();
  });

  it("passes selection at exactly 100 MiB and detects a short original while streaming", async () => {
    mocks.findDocuments.mockResolvedValueOnce([{ ...document, sizeBytes: 100 * 1024 * 1024 }]);
    await expect(prepare()).rejects.toMatchObject({ code: "ARCHIVE_ORIGINAL_UNAVAILABLE" });
    expect(mocks.openFile).toHaveBeenCalledWith(document.storageKey);
  });

  it("cleans the staging directory after finalization fails", async () => {
    vi.spyOn(ZipArchive.prototype, "finalize").mockRejectedValueOnce(new Error("Cannot finalize"));
    await expect(prepare()).rejects.toMatchObject({ code: "ARCHIVE_FAILED" });
    const directory = await vi.mocked(mkdtemp).mock.results[0].value;
    await expect(stat(directory)).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("destroys a pending original when the request is cancelled", async () => {
    const source = new PassThrough();
    const controller = new AbortController();
    let started!: () => void;
    const reading = new Promise<void>((resolve) => {
      started = resolve;
    });
    mocks.openFile.mockImplementationOnce(() => {
      started();
      return source;
    });
    const result = prepare(controller.signal);
    await reading;
    controller.abort();
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    expect(source.destroyed).toBe(true);
  });
});

describe("archive HTTP transport with controlled streams", () => {
  let server: Server;
  let url: string;

  beforeEach(async () => {
    const app = express();
    app.get("/:id", downloadInvoiceArchive);
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/66666666-6666-4666-8666-666666666666?from=${dates.from}&to=${dates.to}`;
  });

  afterEach(async () => {
    const closed = new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    server.closeAllConnections();
    await closed;
  });

  async function expectStagingRemoved(index: number) {
    const directory = await vi.mocked(mkdtemp).mock.results[index].value;
    await expect
      .poll(async () => {
        try {
          await stat(directory);
          return false;
        } catch (error) {
          return (error as NodeJS.ErrnoException).code === "ENOENT";
        }
      })
      .toBe(true);
  }

  async function expectCleanAndRetry() {
    await expectStagingRemoved(0);
    const retried = await fetch(url);
    expect(retried.status).toBe(200);
    expect(
      Buffer.from(await retried.arrayBuffer())
        .subarray(0, 2)
        .toString(),
    ).toBe("PK");
    await expectStagingRemoved(1);
  }

  it("disconnects during preparation, closes the source and frees the export slot", async () => {
    const source = new PassThrough();
    let start!: () => void;
    const started = new Promise<void>((resolve) => {
      start = resolve;
    });
    mocks.openFile.mockImplementationOnce(() => {
      start();
      return source;
    });
    const received = vi.fn();
    const client = get(url, received);
    client.on("error", () => {});
    await started;
    expect(received).not.toHaveBeenCalled();
    const closed = once(source, "close").catch((error: NodeJS.ErrnoException) => {
      expect(error.code).toBe("ABORT_ERR");
    });
    client.destroy();
    await closed;
    expect(source.destroyed).toBe(true);
    await expectCleanAndRetry();
  });

  function stageTransmission() {
    const openArchive = vi.mocked(open).getMockImplementation()!;
    const source = new PassThrough();
    const close = vi.fn();
    vi.mocked(open).mockImplementationOnce(async (path, flags, mode) => {
      const file = await openArchive(path, flags, mode);
      const size = (await file.stat()).size;
      const bytes = await file.readFile();
      await file.close();
      source.write(bytes.subarray(0, 8));
      return {
        stat: async () => ({ size }),
        createReadStream: () => source,
        close,
      } as unknown as typeof file;
    });
    return { source, close };
  }

  it("cleans up when the client disconnects after ZIP bytes are sent", async () => {
    const { source, close } = stageTransmission();
    const first = await new Promise<{ chunk: Buffer; size: number }>((resolve, reject) => {
      const client = get(url, (response) => {
        response.on("error", () => {});
        response.once("data", (chunk: Buffer) => {
          resolve({ chunk, size: Number(response.headers["content-length"]) });
          client.destroy();
        });
      });
      client.once("error", reject);
    });
    expect(first.chunk.subarray(0, 2).toString()).toBe("PK");
    expect(first.chunk.length).toBeLessThan(first.size);
    await expectCleanAndRetry();
    expect(source.destroyed).toBe(true);
    expect(close).toHaveBeenCalledOnce();
  });

  it("terminates a started download on a read error without a JSON suffix", async () => {
    const { source, close } = stageTransmission();
    const result = await new Promise<{ bytes: Buffer; complete: boolean }>((resolve, reject) => {
      const client = get(url, (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.once("data", () => source.destroy(new Error("Archive read failed")));
        response.on("error", () => {});
        response.once("close", () =>
          resolve({
            bytes: Buffer.concat(chunks),
            complete: response.complete,
          }),
        );
      });
      client.on("error", reject);
    });
    expect(result.complete).toBe(false);
    expect(result.bytes.length).toBe(8);
    expect(result.bytes.subarray(0, 2).toString()).toBe("PK");
    await expectCleanAndRetry();
    expect(close).toHaveBeenCalledOnce();
  });

  it("withholds the ZIP if the assignment is revoked before delivery", async () => {
    mocks.findClient.mockResolvedValueOnce({ id: "client" }).mockResolvedValueOnce(null);
    const response = await fetch(url);
    expect(response.status).toBe(404);
    expect(response.headers.get("content-disposition")).toBeNull();
    expect(await response.json()).toMatchObject({ code: "CLIENT_NOT_FOUND" });
    await expectCleanAndRetry();
  });

  it("returns JSON without ZIP headers and cleans up if finalization fails", async () => {
    vi.spyOn(ZipArchive.prototype, "finalize").mockRejectedValueOnce(new Error("Cannot finalize"));
    const response = await fetch(url);
    expect(response.status).toBe(500);
    expect(response.headers.get("content-type")).toMatch(/^application\/json/);
    expect(response.headers.get("content-disposition")).toBeNull();
    expect(await response.json()).toMatchObject({ code: "ARCHIVE_FAILED" });
    await expectCleanAndRetry();
  });

  it("returns JSON without ZIP headers when an original file is missing on disk", async () => {
    mocks.openFile.mockImplementationOnce(() => createReadStream(join(tmpdir(), randomUUID())));
    const response = await fetch(url);
    expect(response.status).toBe(500);
    expect(response.headers.get("content-disposition")).toBeNull();
    expect(await response.json()).toMatchObject({ code: "ARCHIVE_ORIGINAL_UNAVAILABLE" });
    await expectCleanAndRetry();
  });

  it("returns 503 without ZIP headers if the staging filesystem is unavailable", async () => {
    vi.mocked(mkdtemp).mockRejectedValueOnce(
      Object.assign(new Error("No disk"), { code: "ENOSPC" }),
    );
    const response = await fetch(url);
    expect(response.status).toBe(503);
    expect(response.headers.get("content-disposition")).toBeNull();
    expect(await response.json()).toMatchObject({ code: "ARCHIVE_BUSY" });
  });

  it("rejects an Archiver warning even when finalization itself resolves", async () => {
    vi.spyOn(ZipArchive.prototype, "finalize").mockImplementationOnce(function (this: ZipArchive) {
      this.emit("warning", Object.assign(new Error("Entry not found"), { code: "ENOENT" }));
      return Promise.resolve();
    });
    const response = await fetch(url);
    expect(response.status).toBe(500);
    expect(response.headers.get("content-disposition")).toBeNull();
    expect(await response.json()).toMatchObject({ code: "ARCHIVE_FAILED" });
    await expectCleanAndRetry();
  });

  it("returns a distinct 503 when the preparation deadline expires", async () => {
    vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(AbortSignal.abort());
    const response = await fetch(url);
    expect(response.status).toBe(503);
    expect(response.headers.get("content-disposition")).toBeNull();
    expect(await response.json()).toMatchObject({ code: "ARCHIVE_TIMEOUT" });
  });
});
