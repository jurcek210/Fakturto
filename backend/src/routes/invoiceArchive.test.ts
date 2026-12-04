import { createHash, randomUUID } from "node:crypto";
import { mkdir, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import request from "supertest";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { fromBufferPromise } from "yauzl";
import { app } from "../app.js";
import { config } from "../config.js";
import { prisma } from "../db.js";
import { InvoiceStatus } from "../generated/prisma/enums.js";
import { reserveArchive } from "../invoiceArchive.js";
import { deleteFile, saveFile } from "../storage.js";
import { createWorld, type World } from "../test/fixtures.js";

let world: World | undefined;
const savedKeys: string[] = [];
const range = "?from=2024-02-29&to=2024-03-02";
const archiveUrl = (id: string, query = range) => `/api/clients/${id}/invoice-archive${query}`;
const w = () => world!;
const authorized = (id = w().clientA.id, query = range) =>
  request(app).get(archiveUrl(id, query)).set("Authorization", w().auth(w().accountant));

beforeAll(async () => {
  const inGitHubActions = process.env.CI === "true" && process.env.GITHUB_ACTIONS === "true";
  const expected = inGitHubActions
    ? { host: "localhost", port: "5432", db: "fakturto_test", role: "test" }
    : { host: "127.0.0.1", port: "55432", db: "fakturto_registration_t01", role: "fakturto_test" };
  const url = new URL(config.DATABASE_URL);
  expect([url.hostname, url.port, url.pathname, url.username]).toEqual([
    expected.host,
    expected.port,
    `/${expected.db}`,
    expected.role,
  ]);
  const [target] = await prisma.$queryRaw<Array<{ db: string; role: string; version: number }>>`
    SELECT current_database() AS db, current_user AS role,
      current_setting('server_version_num')::int AS version
  `;
  expect([target.db, target.role, Math.floor(target.version / 10000)]).toEqual([
    expected.db,
    expected.role,
    17,
  ]);
  if (inGitHubActions) {
    expect(resolve(config.UPLOAD_DIR)).toBe(resolve(join(tmpdir(), "fakturko-test-uploads")));
    await mkdir(config.UPLOAD_DIR, { recursive: true });
  }
  const uploads = await realpath(config.UPLOAD_DIR);
  expect(dirname(uploads)).toBe(await realpath(tmpdir()));
  expect(basename(uploads)).toMatch(
    inGitHubActions ? /^fakturko-test-uploads$/ : /^fakturto-us16-uploads-/,
  );
  world = await createWorld();
});

afterAll(async () => {
  try {
    await Promise.all(savedKeys.map(deleteFile));
    await world?.cleanup();
  } finally {
    await prisma.$disconnect();
  }
});

afterEach(async () => {
  if (!world) return;
  await expect
    .poll(() => {
      try {
        reserveArchive(w().accountant.id)();
        return true;
      } catch {
        return false;
      }
    })
    .toBe(true);
});

const formats = [
  {
    mimeType: "application/pdf",
    extension: "pdf",
    bytes: Buffer.from("%PDF-1.4\n% export test\n"),
  },
  { mimeType: "image/jpeg", extension: "jpg", bytes: Buffer.from([255, 216, 255, 217]) },
  {
    mimeType: "image/png",
    extension: "png",
    bytes: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  },
];

async function addDocument(
  invoiceId: string,
  format = formats[0],
  kind: "ORIGINAL" | "PAYMENT_CONFIRMATION" = "ORIGINAL",
  store = true,
) {
  const storageKey = `archive-tests/${randomUUID()}.${format.extension}`;
  if (store) {
    await saveFile(storageKey, format.bytes);
    savedKeys.push(storageKey);
  }
  return prisma.document.create({
    data: {
      invoiceId,
      kind,
      storageKey,
      originalFilename: `original.${format.extension}`,
      mimeType: format.mimeType,
      sizeBytes: format.bytes.length,
      sha256: createHash("sha256").update(format.bytes).digest("hex"),
      uploadedById: w().accountant.id,
    },
  });
}

describe("GET /api/clients/:id/invoice-archive", () => {
  it("requires an active authenticated user and rejects a forged token", async () => {
    const path = archiveUrl(w().clientA.id);
    const inactive = await w().user("archive-inactive", "ACCOUNTANT");
    const token = w().auth(inactive);
    await prisma.user.update({ where: { id: inactive.id }, data: { isActive: false } });
    for (const authorization of ["", "Bearer abc.def.ghi", token]) {
      const response = await request(app).get(path).set("Authorization", authorization);
      expect(response.status).toBe(401);
      expect(response.body.code).toBe("NOT_AUTHENTICATED");
      expect(response.headers["cache-control"]).toBe("private, no-store");
    }
  });

  it("forbids an administrator and a member of the selected client", async () => {
    for (const user of [w().admin, w().clientUser]) {
      const response = await request(app)
        .get(archiveUrl(w().clientA.id))
        .set("Authorization", w().auth(user));
      expect(response.status).toBe(403);
      expect(response.body.code).toBe("FORBIDDEN");
    }
  });

  it("gives the same 404 for unassigned, inactive, unknown and invalid clients", async () => {
    const ids = [w().clientB.id, randomUUID(), "invalid"];
    for (const id of ids) {
      const response = await authorized(id);
      expect(response.status).toBe(404);
      expect(response.body.code).toBe("CLIENT_NOT_FOUND");
    }
    await prisma.client.update({ where: { id: w().clientA.id }, data: { isActive: false } });
    try {
      const response = await authorized();
      expect(response.status).toBe(404);
      expect(response.body.code).toBe("CLIENT_NOT_FOUND");
    } finally {
      await prisma.client.update({ where: { id: w().clientA.id }, data: { isActive: true } });
    }
  });

  it.each([
    "",
    "?from=2023-02-29&to=2023-03-01",
    "?from=2024-03-01&to=2024-02-29",
    "?from=2024-02-29&from=2024-02-29&to=2024-02-29",
  ])("returns 400 for a bad query %s", async (query) => {
    const response = await authorized(w().clientA.id, query);
    expect(response.status).toBe(400);
    expect(response.body.code).toBe("INVALID_ARCHIVE_QUERY");
  });

  it("returns an empty 204 even if an undated invoice belongs to the client", async () => {
    const response = await authorized(w().clientA.id, "?from=2030-01-01&to=2030-01-01");
    expect(response.status).toBe(204);
    expect(response.text).toBe("");
    expect(response.headers["content-disposition"]).toBeUndefined();
  });

  it("includes both edges and all statuses in a readable ZIP, without other files", async () => {
    const expected = new Map<string, Buffer>();
    const csvRows: string[] = [];
    const statuses = Object.values(InvoiceStatus);
    for (const [index, status] of statuses.entries()) {
      const date =
        index === 0 ? "2024-02-29" : index === statuses.length - 1 ? "2024-03-02" : "2024-03-01";
      const format = formats[index % formats.length];
      const number = String(index).padStart(4, "0");
      const invoice = await w().invoice(w().clientA.id, status, {
        issueDate: new Date(date),
        issuerName: "Žan",
        invoiceNumber: number,
        amount: "12.30",
      });
      await addDocument(invoice.id, format);
      if (index === 0) await addDocument(invoice.id, format, "PAYMENT_CONFIRMATION");
      expected.set(
        `${date.slice(0, 4)}/${date.slice(5, 7)}/${date}_Žan_${number}.${format.extension}`,
        format.bytes,
      );
      csvRows.push(`"Žan";"${number}";${date};;12,30;;;${status};`);
    }
    const foreign = await w().invoice(w().clientB.id, "IN_REVIEW", {
      issueDate: new Date("2024-03-01"),
    });
    const outside = await w().invoice(w().clientA.id, "IN_REVIEW", {
      issueDate: new Date("2024-03-03"),
    });
    await addDocument(foreign.id);
    await addDocument(outside.id);

    const response = await authorized()
      .buffer(true)
      .parse((stream, done) => {
        const chunks: Buffer[] = [];
        stream.on("data", (chunk: Buffer) => chunks.push(chunk));
        stream.once("error", done);
        stream.once("end", () => done(null, Buffer.concat(chunks)));
      });
    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toBe("application/zip");
    expect(response.headers["content-disposition"]).toBe(
      'attachment; filename="racuni_2024-02-29_2024-03-02.zip"',
    );
    expect(Buffer.isBuffer(response.body)).toBe(true);
    expect(Number(response.headers["content-length"])).toBe(response.body.length);
    const zip = await fromBufferPromise(response.body);
    const entries = new Map<string, Buffer>();
    for await (const entry of zip.eachEntry()) {
      const chunks: Buffer[] = [];
      for await (const chunk of await zip.openReadStreamPromise(entry))
        chunks.push(chunk as Buffer);
      entries.set(entry.fileName, Buffer.concat(chunks));
    }
    const csv = entries.get("racuni.csv")!;
    expect(csv.subarray(0, 3)).toEqual(Buffer.from([239, 187, 191]));
    const [header, ...rows] = csv.toString("utf8").slice(1).trimEnd().split("\r\n");
    expect(header.split(";")).toHaveLength(9);
    expect(rows.every((row) => row.split(";").length === 9)).toBe(true);
    expect(rows.sort()).toEqual(csvRows.sort());
    entries.delete("racuni.csv");
    expect(entries).toEqual(expected);
  });

  it("returns JSON 500 without ZIP headers if a registered original is missing", async () => {
    const invoice = await w().invoice(w().clientA.id, "IN_REVIEW", {
      issueDate: new Date("2024-04-01"),
    });
    await addDocument(invoice.id, formats[0], "ORIGINAL", false);
    const response = await authorized(w().clientA.id, "?from=2024-04-01&to=2024-04-01");
    expect(response.status).toBe(500);
    expect(response.body.code).toBe("ARCHIVE_ORIGINAL_UNAVAILABLE");
    expect(response.headers["content-disposition"]).toBeUndefined();
  });

  it("returns 422 for an oversized selection before attempting to read the original", async () => {
    const invoice = await w().invoice(w().clientA.id, "IN_REVIEW", {
      issueDate: new Date("2024-05-01"),
    });
    const document = await addDocument(invoice.id, formats[0], "ORIGINAL", false);
    await prisma.document.update({
      where: { id: document.id },
      data: { sizeBytes: 100 * 1024 * 1024 + 1 },
    });
    const response = await authorized(w().clientA.id, "?from=2024-05-01&to=2024-05-01");
    expect(response.status).toBe(422);
    expect(response.body.code).toBe("ARCHIVE_LIMIT");
  });

  it("returns 429 for an active export of this user and 503 if the process is full", async () => {
    const release = reserveArchive(w().accountant.id);
    try {
      expect((await authorized()).status).toBe(429);
    } finally {
      release();
    }
    const slots = [reserveArchive(randomUUID()), reserveArchive(randomUUID())];
    try {
      const response = await authorized();
      expect(response.status).toBe(503);
      expect(response.body.code).toBe("ARCHIVE_BUSY");
    } finally {
      slots.forEach((free) => free());
    }
  });
});
