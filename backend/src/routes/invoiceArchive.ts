import { open } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import type { Request, Response } from "express";
import { z } from "zod";
import {
  archiveQuerySchema,
  InvoiceArchiveError,
  prepareInvoiceArchive,
  recheckArchiveAccess,
  reserveArchive,
} from "../invoiceArchive.js";
import { currentUser } from "../middleware/auth.js";

const preparationMs = 90_000;
const transmissionMs = 120_000;

export async function downloadInvoiceArchive(req: Request, res: Response) {
  if (res.destroyed) return;
  const client = z.uuid().safeParse(req.params.id);
  if (!client.success) {
    const error = new InvoiceArchiveError("notFound");
    res.status(error.status).json({ error: error.message, code: error.code });
    return;
  }
  const dates = archiveQuerySchema.safeParse(req.query);
  if (!dates.success) {
    res.status(400).json({
      error: "Neveljavno obdobje izvoza",
      code: "INVALID_ARCHIVE_QUERY",
      details: z.flattenError(dates.error),
    });
    return;
  }

  const disconnected = new AbortController();
  const onClose = () => {
    if (!res.writableFinished) disconnected.abort();
  };
  res.once("close", onClose);
  const preparation = AbortSignal.timeout(preparationMs);
  const signal = AbortSignal.any([preparation, disconnected.signal]);
  let cleanup: (() => Promise<void>) | undefined;
  let release: (() => void) | undefined;
  try {
    const user = currentUser(req);
    release = reserveArchive(user.id);
    const archive = await prepareInvoiceArchive(client.data, user, dates.data, signal);
    cleanup = archive?.cleanup;
    signal.throwIfAborted();
    await recheckArchiveAccess(client.data, user);
    signal.throwIfAborted();
    if (!archive) {
      res.status(204).end();
      return;
    }
    const file = await open(archive.path, "r");
    try {
      const { size } = await file.stat();
      signal.throwIfAborted();
      res.set({
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="racuni_${dates.data.from}_${dates.data.to}.zip"`,
        "Content-Length": String(size),
      });
      // From this point an I/O failure terminates the response without a JSON suffix.
      res.status(200).flushHeaders();
      await pipeline(file.createReadStream(), res, {
        signal: AbortSignal.any([disconnected.signal, AbortSignal.timeout(transmissionMs)]),
      });
    } finally {
      await file.close();
    }
  } catch (cause) {
    if (res.destroyed || disconnected.signal.aborted) return;
    if (res.headersSent) {
      res.destroy();
      return;
    }
    const error = preparation.aborted
      ? new InvoiceArchiveError("timeout")
      : cause instanceof InvoiceArchiveError
        ? cause
        : new InvoiceArchiveError("failed");
    res.status(error.status).json({ error: error.message, code: error.code });
  } finally {
    res.off("close", onClose);
    await cleanup?.();
    release?.();
  }
}
