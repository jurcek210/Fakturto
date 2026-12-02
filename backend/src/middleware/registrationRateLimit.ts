import type { RequestHandler } from "express";
import { reserveRegistrationAttempt } from "../registrationQuota.js";

export const limitRegistrationRequests: RequestHandler = async (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  let retryAfter: number | null;
  try {
    retryAfter = await reserveRegistrationAttempt();
  } catch {
    res.status(503).json({ error: "Registracija trenutno ni na voljo" });
    return;
  }

  if (retryAfter !== null) {
    res.set("Retry-After", String(retryAfter));
    res.status(429).json({ error: "Preveč zahtev. Poskusite znova pozneje." });
    return;
  }

  next();
};
