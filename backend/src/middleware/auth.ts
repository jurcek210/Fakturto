import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { config } from "../config.js";
import { prisma } from "../db.js";

// CLIENT = user at a client company (firm_role is empty in the database)
export type Role = "ADMIN" | "ACCOUNTANT" | "CLIENT";
export type AuthUser = { id: string; role: Role };

declare module "express-serve-static-core" {
  interface Request {
    user?: AuthUser;
  }
  interface Locals {
    includeAuthErrorCode?: boolean;
  }
}

function sendAuthError(res: Response, status: 401 | 403) {
  const error = status === 401 ? "Not authenticated" : "Forbidden";
  const code = status === 401 ? "NOT_AUTHENTICATED" : "FORBIDDEN";
  res.status(status).json(res.locals.includeAuthErrorCode ? { error, code } : { error });
}

// Every protected route: valid access token + the user still exists and is active
export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  const token = header?.startsWith("Bearer ") ? header.slice(7) : undefined;

  let userId: string | undefined;
  try {
    const payload = token ? jwt.verify(token, config.JWT_SECRET) : undefined;
    userId = typeof payload === "object" ? payload.sub : undefined;
  } catch {
    userId = undefined; // expired or forged token
  }

  const user = userId ? await prisma.user.findUnique({ where: { id: userId } }) : null;
  if (!user || !user.isActive) {
    sendAuthError(res, 401);
    return;
  }

  req.user = { id: user.id, role: user.firmRole ?? "CLIENT" };
  next();
}

// Use after requireAuth: only the listed roles may continue, everybody else gets 403
export const requireRole =
  (...roles: Role[]) =>
  (req: Request, res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) {
      sendAuthError(res, 403);
      return;
    }
    next();
  };

// The user set by requireAuth (routes behind requireAuth always have it)
export function currentUser(req: Request): AuthUser {
  if (!req.user) throw new Error("requireAuth must run before this route");
  return req.user;
}
