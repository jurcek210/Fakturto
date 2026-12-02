import cookieParser from "cookie-parser";
import express, { type NextFunction, type Request, type Response } from "express";
import { prisma } from "./db.js";
import { TransitionError } from "./invoiceStatus.js";
import { authRouter, registrationRouter } from "./routes/auth.js";
import { clientsRouter } from "./routes/clients.js";
import { invoicesRouter } from "./routes/invoices.js";
import { usersRouter } from "./routes/users.js";

// The Express app without app.listen – so tests can use it without starting a server
export const app = express();
app.use("/api/auth", registrationRouter);
app.use(express.json());
app.use(cookieParser()); // reads cookies into req.cookies (refresh token)
app.use("/api/auth", authRouter);
app.use("/api/clients", clientsRouter);
app.use("/api/invoices", invoicesRouter);
app.use("/api/users", usersRouter);

// Parser and database errors can contain invitation inputs or personal data.
app.use(
  ["/api/auth/register", "/api/users"],
  (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    res.set("Cache-Control", "no-store");
    const status = err && typeof err === "object" && "status" in err ? err.status : undefined;
    if (status === 400 || status === 413 || status === 415) {
      res.status(status).json({ error: "Neveljavna zahteva" });
      return;
    }
    console.error("Invitation API failed");
    res.status(500).json({ error: "Internal server error" });
  },
);

// a check if the backend is running and the database is reachable
app.get("/health", async (_req, res) => {
  await prisma.$queryRaw`SELECT 1`;
  res.json({ status: "ok", database: "ok" });
});

// Unknown URL → 404 as JSON
app.use((_req: Request, res: Response) => {
  res.status(404).json({ error: "Not found" });
});

// Unexpected errors → log them, and send the user only a generic message
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  // A forbidden or impossible status change → 403 / 409 with the reason
  if (err instanceof TransitionError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  console.error(err);
  res.status(500).json({ error: "Internal server error" });
});
