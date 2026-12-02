import { Router, type Response } from "express";
import { z } from "zod";
import { currentUser, requireAuth, requireRole } from "../middleware/auth.js";
import {
  InvitationError,
  issueInvitation,
  listPendingInvitations,
  reissueInvitation,
} from "../userInvitations.js";

export const usersRouter = Router();

usersRouter.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
usersRouter.use(requireAuth, requireRole("ADMIN"));

const issueSchema = z.strictObject({
  fullName: z.string().trim().min(1).max(200),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  clientIds: z
    .array(z.uuid().transform((id) => id.toLowerCase()))
    .min(1)
    .max(500)
    .refine((ids) => new Set(ids).size === ids.length, "Podjetja se ne smejo ponavljati"),
});

const pageNumber = z.string().regex(/^\d+$/).transform(Number);
const listSchema = z.strictObject({
  page: pageNumber.pipe(z.number().int().min(1).max(2_147_483_647)).default(1),
  pageSize: pageNumber.pipe(z.number().int().min(1).max(500)).default(20),
  search: z.string().trim().max(254).optional(),
});
const reissueParams = z.strictObject({ userId: z.uuid() });
const reissueBody = z.strictObject({}).optional();

const invitationErrors = {
  INVALID_CLIENTS: [400, "Izberite veljavna aktivna podjetja"],
  DUPLICATE_EMAIL: [409, "Uporabnik s tem e-poštnim naslovom že obstaja"],
  USER_NOT_FOUND: [404, "Uporabnik ne obstaja"],
  NOT_PENDING: [409, "Uporabnik ne čaka na prvo aktivacijo"],
  RETRY_LATER: [503, "Poskusite znova pozneje"],
} as const;

function sendInvitationError(error: unknown, res: Response) {
  if (!(error instanceof InvitationError) || error.code === "INVALID_INVITATION") throw error;
  const [status, message] = invitationErrors[error.code];
  res.status(status).json({ error: message });
}

usersRouter.post("/invitations", async (req, res) => {
  const parsed = issueSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: "Neveljavni podatki",
      details: z.flattenError(parsed.error).fieldErrors,
    });
    return;
  }
  try {
    res.status(201).json(await issueInvitation(currentUser(req), parsed.data));
  } catch (error) {
    sendInvitationError(error, res);
  }
});

usersRouter.get("/invitations", async (req, res) => {
  const parsed = listSchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({
      error: "Neveljavni parametri poizvedbe",
      details: z.flattenError(parsed.error).fieldErrors,
    });
    return;
  }
  res.json(await listPendingInvitations(parsed.data));
});

usersRouter.post("/:userId/invitations/reissue", async (req, res) => {
  const params = reissueParams.safeParse(req.params);
  if (!params.success) {
    res.status(404).json({ error: "Uporabnik ne obstaja" });
    return;
  }
  if (!reissueBody.safeParse(req.body).success) {
    res.status(400).json({ error: "Neveljavni podatki" });
    return;
  }
  try {
    res.json(await reissueInvitation(params.data.userId));
  } catch (error) {
    sendInvitationError(error, res);
  }
});
