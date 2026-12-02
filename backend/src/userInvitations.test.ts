import { createHash, randomUUID } from "node:crypto";
import argon2 from "argon2";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { prisma } from "./db.js";
import { createWorld, type World } from "./test/fixtures.js";
import { acceptInvitation, issueInvitation, reissueInvitation } from "./userInvitations.js";

const lifetimeMs = 72 * 60 * 60 * 1000;
const emailForTest = () => `invitation-${randomUUID()}@example.test`;
const testEmails = new Set<string>();
let world: World;

beforeAll(async () => {
  world = await createWorld();
});

afterAll(async () => {
  try {
    const where = { email: { in: [...testEmails] } };
    await prisma.clientMembership.deleteMany({ where: { user: where } });
    await prisma.user.deleteMany({ where });
    await world?.cleanup();
  } finally {
    await prisma.$disconnect();
  }
});

function issue(email = emailForTest(), clientIds = [world.clientA.id]) {
  testEmails.add(email.trim().toLowerCase());
  return issueInvitation(
    { id: world.admin.id, role: "ADMIN" },
    { fullName: "  Povabljena oseba  ", email, clientIds },
  );
}

function acceptance(email: string, registrationPath: string) {
  return {
    token: new URLSearchParams(registrationPath.split("#")[1]).get("token") ?? "",
    fullName: "  Potrjeno ime  ",
    email,
    password: "  sinteticno geslo  ",
  };
}

describe("issueInvitation", () => {
  it("retries a transaction conflict reported by the driver at commit", async () => {
    const conflict = new Error("TransactionWriteConflict", {
      cause: { kind: "TransactionWriteConflict", originalCode: "40001" },
    });
    conflict.name = "DriverAdapterError";
    const transaction = vi.spyOn(prisma, "$transaction").mockRejectedValueOnce(conflict);
    try {
      await expect(issue()).resolves.toMatchObject({ userId: expect.any(String) });
      expect(transaction).toHaveBeenCalledTimes(2);
    } finally {
      transaction.mockRestore();
    }
  });

  it("creates an inactive account, its memberships and a hashed invitation", async () => {
    const email = emailForTest();
    const result = await issue(`  ${email.toUpperCase()}  `, [world.clientA.id, world.clientB.id]);
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: result.userId },
      include: { memberships: true, invitation: true },
    });
    const { token } = acceptance(email, result.registrationPath);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(user).toMatchObject({
      email,
      fullName: "Povabljena oseba",
      isActive: false,
      firmRole: null,
      passwordHash: null,
      invitation: {
        email,
        tokenHash: createHash("sha256").update(token).digest("hex"),
        expiresAt: result.expiresAt,
        consumedAt: null,
      },
    });
    expect(user.invitation!.expiresAt.getTime() - user.invitation!.issuedAt.getTime()).toBe(
      lifetimeMs,
    );
    expect(user.memberships.map(({ clientId }) => clientId).sort()).toEqual(
      [world.clientA.id, world.clientB.id].sort(),
    );
  });

  it("rejects empty, repeated, missing and inactive company selections without creating a user", async () => {
    const email = emailForTest();
    await prisma.client.update({ where: { id: world.clientB.id }, data: { isActive: false } });
    try {
      for (const ids of [
        [],
        [world.clientA.id, world.clientA.id],
        [world.clientA.id, randomUUID()],
        [world.clientA.id, world.clientB.id],
      ]) {
        await expect(issue(email, ids)).rejects.toMatchObject({ code: "INVALID_CLIENTS" });
      }
      expect(await prisma.user.findUnique({ where: { email } })).toBeNull();
    } finally {
      await prisma.client.update({ where: { id: world.clientB.id }, data: { isActive: true } });
    }
  });

  it("rejects duplicates matching a legacy email and concurrent normalized emails", async () => {
    const legacyEmail = ` ${emailForTest().toUpperCase()} `;
    testEmails.add(legacyEmail);
    await prisma.user.create({
      data: { email: legacyEmail, fullName: "Starejši zapis", isActive: false },
    });
    await expect(issue(legacyEmail)).rejects.toMatchObject({ code: "DUPLICATE_EMAIL" });

    const email = emailForTest();
    const results = await Promise.allSettled([issue(email), issue(`  ${email.toUpperCase()}  `)]);
    expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
    expect(results).toContainEqual(
      expect.objectContaining({
        status: "rejected",
        reason: expect.objectContaining({ code: "DUPLICATE_EMAIL" }),
      }),
    );
    expect(await prisma.user.count({ where: { email } })).toBe(1);
  });
});

describe("acceptInvitation and reissueInvitation", () => {
  it("checks expiration at the exact millisecond and checks again after hashing", async () => {
    const email = emailForTest();
    const { userId, registrationPath, expiresAt } = await issue(email);
    const input = acceptance(email, registrationPath);
    const hash = argon2.hash.bind(argon2);
    vi.useFakeTimers({ toFake: ["Date"] });
    const spy = vi.spyOn(argon2, "hash");
    try {
      vi.setSystemTime(expiresAt);
      await expect(acceptInvitation(input)).rejects.toMatchObject({ code: "INVALID_INVITATION" });
      expect(spy).not.toHaveBeenCalled();

      const beforeExpiry = expiresAt.getTime() - 1;
      vi.setSystemTime(beforeExpiry);
      spy.mockImplementationOnce(async (password) => {
        vi.setSystemTime(expiresAt);
        return hash(password);
      });
      await expect(acceptInvitation(input)).rejects.toMatchObject({ code: "INVALID_INVITATION" });
      expect(await prisma.userInvitation.findUniqueOrThrow({ where: { userId } })).toMatchObject({
        consumedAt: null,
      });

      vi.setSystemTime(beforeExpiry);
      await acceptInvitation(input);
      expect(await prisma.userInvitation.findUniqueOrThrow({ where: { userId } })).toMatchObject({
        consumedAt: new Date(beforeExpiry),
        tokenHash: null,
      });
    } finally {
      spy.mockRestore();
      vi.useRealTimers();
    }
  });

  it("rejects mismatched, malformed, expired and replaced invitations and activates with the new token", async () => {
    const email = emailForTest();
    const { userId, registrationPath } = await issue(email);
    const original = acceptance(email, registrationPath);
    await expect(acceptInvitation({ ...original, email: emailForTest() })).rejects.toMatchObject({
      code: "INVALID_INVITATION",
    });
    await expect(acceptInvitation({ ...original, token: "invalid" })).rejects.toMatchObject({
      code: "INVALID_INVITATION",
    });
    await prisma.userInvitation.update({
      where: { userId },
      data: { expiresAt: new Date() },
    });
    await expect(acceptInvitation(original)).rejects.toMatchObject({ code: "INVALID_INVITATION" });

    const renewed = await reissueInvitation(userId);
    const stored = await prisma.userInvitation.findUniqueOrThrow({ where: { userId } });
    expect(renewed.expiresAt.getTime() - stored.issuedAt.getTime()).toBe(lifetimeMs);
    await expect(acceptInvitation(original)).rejects.toMatchObject({ code: "INVALID_INVITATION" });
    const updated = acceptance(` ${email.toUpperCase()} `, renewed.registrationPath);
    await acceptInvitation(updated);

    const user = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: { memberships: true, invitation: true },
    });
    expect(user).toMatchObject({
      email,
      isActive: true,
      firmRole: null,
      fullName: "Potrjeno ime",
      memberships: [expect.objectContaining({ clientId: world.clientA.id })],
      invitation: { consumedAt: expect.any(Date), tokenHash: null },
    });
    expect(await argon2.verify(user.passwordHash!, updated.password)).toBe(true);
    expect(await argon2.verify(user.passwordHash!, updated.password.trim())).toBe(false);
    await prisma.user.update({ where: { id: userId }, data: { isActive: false } });
    await expect(reissueInvitation(userId)).rejects.toMatchObject({ code: "NOT_PENDING" });
    await expect(acceptInvitation(updated)).rejects.toMatchObject({ code: "INVALID_INVITATION" });
    await expect(reissueInvitation(randomUUID())).rejects.toMatchObject({ code: "USER_NOT_FOUND" });
  });

  it("allows only one concurrent activation", async () => {
    const email = emailForTest();
    const { registrationPath, userId } = await issue(email);
    const input = acceptance(email, registrationPath);
    const bothHashing = Promise.withResolvers<void>();
    const hash = argon2.hash.bind(argon2);
    let arrivals = 0;
    const spy = vi.spyOn(argon2, "hash").mockImplementation(async (password) => {
      if (++arrivals === 2) bothHashing.resolve();
      await bothHashing.promise;
      return hash(password);
    });
    const results = await Promise.allSettled([
      acceptInvitation(input),
      acceptInvitation({ ...input, fullName: "Drugi vnos" }),
    ]).finally(() => spy.mockRestore());
    expect(results.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
    expect(results).toContainEqual(
      expect.objectContaining({
        status: "rejected",
        reason: expect.objectContaining({ code: "INVALID_INVITATION" }),
      }),
    );
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: { invitation: true, memberships: true },
    });
    expect(user).toMatchObject({
      isActive: true,
      firmRole: null,
      fullName: results[0].status === "fulfilled" ? "Potrjeno ime" : "Drugi vnos",
      invitation: { tokenHash: null, consumedAt: expect.any(Date) },
      memberships: [expect.objectContaining({ clientId: world.clientA.id })],
    });
  });

  it("rejects a token replaced while activation is hashing the password", async () => {
    const email = emailForTest();
    const { userId, registrationPath } = await issue(email);
    const hash = argon2.hash.bind(argon2);
    let reissued: Awaited<ReturnType<typeof reissueInvitation>> | undefined;
    const spy = vi.spyOn(argon2, "hash").mockImplementationOnce(async (password) => {
      reissued = await reissueInvitation(userId);
      return hash(password);
    });
    try {
      await expect(acceptInvitation(acceptance(email, registrationPath))).rejects.toMatchObject({
        code: "INVALID_INVITATION",
      });
    } finally {
      spy.mockRestore();
    }
    if (!reissued) throw new Error("Expected reissue during password hashing");
    await acceptInvitation(acceptance(email, reissued.registrationPath));
    expect(await prisma.user.findUnique({ where: { id: userId } })).toMatchObject({
      isActive: true,
    });
  });
});
