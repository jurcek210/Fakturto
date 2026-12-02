import { createHash, randomBytes } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import argon2 from "argon2";
import { clientScope } from "./access.js";
import { prisma } from "./db.js";
import { Prisma } from "./generated/prisma/client.js";
import type { AuthUser } from "./middleware/auth.js";

const invitationLifetimeMs = 72 * 60 * 60 * 1000;
export const invitationTokenPattern = /^[A-Za-z0-9_-]{43}$/;
const normalizeEmail = (email: string) => email.trim().toLowerCase();
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

type InvitationErrorCode =
  | "INVALID_CLIENTS"
  | "DUPLICATE_EMAIL"
  | "INVALID_INVITATION"
  | "USER_NOT_FOUND"
  | "NOT_PENDING"
  | "RETRY_LATER";

export class InvitationError extends Error {
  constructor(public readonly code: InvitationErrorCode) {
    super(code);
    this.name = "InvitationError";
  }
}

function isPrismaError(error: unknown, code: string) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === code;
}

async function inTransaction<T>(
  operation: (tx: Prisma.TransactionClient) => Promise<T>,
  isolationLevel: Prisma.TransactionIsolationLevel = "ReadCommitted",
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await prisma.$transaction(operation, { isolationLevel });
    } catch (error) {
      // A conflict can also surface directly from the adapter when COMMIT fails.
      const adapterConflict =
        error instanceof Error &&
        error.name === "DriverAdapterError" &&
        typeof error.cause === "object" &&
        error.cause !== null &&
        "kind" in error.cause &&
        error.cause.kind === "TransactionWriteConflict";
      if (!isPrismaError(error, "P2034") && !adapterConflict) throw error;
      if (attempt === 4) throw new InvitationError("RETRY_LATER");
      await setTimeout(20 * 2 ** attempt + Math.random() * 20);
    }
  }
}

function newInvitation() {
  const token = randomBytes(32).toString("base64url");
  const issuedAt = new Date();
  const expiresAt = new Date(issuedAt.getTime() + invitationLifetimeMs);
  return {
    fields: { tokenHash: hashToken(token), issuedAt, expiresAt },
    registrationPath: `/register#token=${token}`,
  };
}

type IssueInvitationInput = { fullName: string; email: string; clientIds: string[] };

export async function issueInvitation(admin: AuthUser, input: IssueInvitationInput) {
  const email = normalizeEmail(input.email);
  const { clientIds } = input;
  if (clientIds.length === 0 || new Set(clientIds).size !== clientIds.length) {
    throw new InvitationError("INVALID_CLIENTS");
  }

  return inTransaction(async (tx) => {
    const count = await tx.client.count({
      where: { ...clientScope(admin), id: { in: clientIds }, isActive: true },
    });
    if (count !== clientIds.length) throw new InvitationError("INVALID_CLIENTS");

    const user = await tx.user
      .create({
        data: {
          email,
          fullName: input.fullName.trim(),
          firmRole: null,
          passwordHash: null,
          isActive: false,
        },
        select: { id: true },
      })
      .catch((error: unknown) => {
        if (isPrismaError(error, "P2002")) throw new InvitationError("DUPLICATE_EMAIL");
        throw error;
      });

    await tx.clientMembership.createMany({
      data: clientIds.map((clientId) => ({ userId: user.id, clientId })),
    });
    const { fields, registrationPath } = newInvitation();
    await tx.userInvitation.create({ data: { ...fields, userId: user.id, email } });
    return { userId: user.id, registrationPath, expiresAt: fields.expiresAt };
  }, "Serializable");
}

const pendingUser = { isActive: false, passwordHash: null, firmRole: null } as const;

export async function listPendingInvitations({
  page,
  pageSize,
  search,
}: {
  page: number;
  pageSize: number;
  search?: string;
}) {
  const where: Prisma.UserWhereInput = {
    ...pendingUser,
    invitation: { is: { consumedAt: null, tokenHash: { not: null } } },
    ...(search
      ? {
          OR: [
            { fullName: { contains: search, mode: "insensitive" } },
            { email: { contains: search, mode: "insensitive" } },
          ],
        }
      : {}),
  };
  const [users, total] = await prisma.$transaction(
    [
      prisma.user.findMany({
        where,
        select: {
          id: true,
          fullName: true,
          email: true,
          invitation: { select: { expiresAt: true } },
        },
        orderBy: [{ fullName: "asc" }, { id: "asc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.user.count({ where }),
    ],
    { isolationLevel: "RepeatableRead" },
  );
  const items = users.flatMap(({ id, fullName, email, invitation }) =>
    invitation ? [{ userId: id, fullName, email, expiresAt: invitation.expiresAt }] : [],
  );
  return { items, total, page, totalPages: Math.ceil(total / pageSize) };
}

function pendingInvitation(email: string) {
  return { email, consumedAt: null, user: { ...pendingUser, email } };
}

function usableInvitation(email: string, tokenHash: string, now: Date) {
  return { ...pendingInvitation(email), tokenHash, expiresAt: { gt: now } };
}

async function lockInvitation(tx: Prisma.TransactionClient, userId: string) {
  await tx.$queryRaw`
    SELECT user_id FROM user_invitations WHERE user_id = ${userId}::uuid FOR UPDATE
  `;
}

type AcceptInvitationInput = { token: string; fullName: string; email: string; password: string };

export async function acceptInvitation(input: AcceptInvitationInput): Promise<void> {
  if (!invitationTokenPattern.test(input.token)) {
    throw new InvitationError("INVALID_INVITATION");
  }
  const email = normalizeEmail(input.email);
  const tokenHash = hashToken(input.token);
  const invitation = await prisma.userInvitation.findUnique({
    where: usableInvitation(email, tokenHash, new Date()),
    select: { userId: true },
  });
  if (!invitation) throw new InvitationError("INVALID_INVITATION");

  const passwordHash = await argon2.hash(input.password);
  const { userId } = invitation;
  await inTransaction(async (tx) => {
    await lockInvitation(tx, userId);
    const now = new Date();
    const consumed = await tx.userInvitation.updateMany({
      where: { userId, ...usableInvitation(email, tokenHash, now) },
      data: { consumedAt: now, tokenHash: null },
    });
    if (consumed.count !== 1) throw new InvitationError("INVALID_INVITATION");

    const activated = await tx.user.updateMany({
      where: { id: userId, email, ...pendingUser },
      data: { fullName: input.fullName.trim(), passwordHash, isActive: true },
    });
    if (activated.count !== 1) throw new InvitationError("INVALID_INVITATION");
  });
}

export async function reissueInvitation(userId: string) {
  return inTransaction(async (tx) => {
    await lockInvitation(tx, userId);
    const user = await tx.user.findUnique({ where: { id: userId }, select: { email: true } });
    if (!user) throw new InvitationError("USER_NOT_FOUND");

    const { fields, registrationPath } = newInvitation();
    const updated = await tx.userInvitation.updateMany({
      where: { userId, ...pendingInvitation(user.email) },
      data: fields,
    });
    if (updated.count !== 1) throw new InvitationError("NOT_PENDING");
    return { userId, registrationPath, expiresAt: fields.expiresAt };
  });
}
