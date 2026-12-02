import { createHash, randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { app } from "../app.js";
import { prisma } from "../db.js";
import type { Prisma } from "../generated/prisma/client.js";
import { createWorld, type World } from "../test/fixtures.js";

// The limiter integration suite owns the shared PostgreSQL quota.
vi.mock("../registrationQuota.js", () => ({ reserveRegistrationAttempt: async () => null }));

const invitationsPath = "/api/users/invitations";
const reissuePath = (id: string) => `/api/users/${id}/invitations/reissue`;
const tokenFrom = (path: string) => new URLSearchParams(path.split("#")[1]).get("token")!;
const marker = randomUUID();
let world: World;

beforeAll(async () => {
  world = await createWorld();
});

afterAll(async () => {
  try {
    const users = { email: { endsWith: `.${marker}@example.test` } };
    await prisma.clientMembership.deleteMany({ where: { user: users } });
    await prisma.user.deleteMany({ where: users });
    await world?.cleanup();
  } finally {
    await prisma.$disconnect();
  }
});

function invitationData(name: string) {
  return {
    fullName: name,
    email: `${randomUUID()}.${marker}@example.test`,
    clientIds: [world.clientA.id],
  };
}

function issue(data: ReturnType<typeof invitationData>) {
  return request(app)
    .post(invitationsPath)
    .set("Authorization", world.auth(world.admin))
    .send(data);
}

function reissue(userId: string) {
  return request(app).post(reissuePath(userId)).set("Authorization", world.auth(world.admin));
}

describe("administrator invitations", () => {
  it("excludes invitation data from parser and database error logs and responses", async () => {
    const sensitive = invitationData("Synthetic confidential input");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const transaction = vi.spyOn(prisma, "$transaction");
    try {
      await request(app)
        .post(invitationsPath)
        .set("Authorization", world.auth(world.admin))
        .type("json")
        .send(JSON.stringify(sensitive).slice(0, -1))
        .expect("Cache-Control", "no-store")
        .expect(400, { error: "Neveljavna zahteva" });
      expect(log).not.toHaveBeenCalled();

      transaction.mockRejectedValueOnce(new Error(JSON.stringify(sensitive)));
      await issue(sensitive)
        .expect("Cache-Control", "no-store")
        .expect(500, { error: "Internal server error" });
      expect(log).toHaveBeenCalledExactlyOnceWith("Invitation API failed");
    } finally {
      transaction.mockRestore();
      log.mockRestore();
    }
  });

  it.each([
    ["issue", () => request(app).post(invitationsPath).send(invitationData("Forbidden"))],
    ["list", () => request(app).get(invitationsPath)],
    ["reissue", () => request(app).post(reissuePath(randomUUID()))],
  ])("requires an authenticated administrator to %s", async (_operation, makeRequest) => {
    await makeRequest().expect("Cache-Control", "no-store").expect(401);
    await makeRequest()
      .set("Authorization", world.auth(world.accountant))
      .expect("Cache-Control", "no-store")
      .expect(403);
  });

  it("issues a manual link and rejects a duplicate normalized address", async () => {
    const data = invitationData("Povabljena oseba");
    const result = await issue(data).expect("Cache-Control", "no-store").expect(201);
    expect(result.body).toEqual({
      userId: expect.any(String),
      registrationPath: expect.stringMatching(/^\/register#token=[\w-]{43}$/),
      expiresAt: expect.any(String),
    });
    await issue({ ...data, email: ` ${data.email.toUpperCase()} ` }).expect(409, {
      error: "Uporabnik s tem e-poštnim naslovom že obstaja",
    });
    const user = await prisma.user.findUniqueOrThrow({
      where: { email: data.email },
      include: { memberships: true },
    });
    expect(user).toMatchObject({
      id: result.body.userId,
      isActive: false,
      firmRole: null,
      passwordHash: null,
      memberships: [expect.objectContaining({ clientId: world.clientA.id })],
    });
    const legacy = invitationData("Starejši uporabnik");
    const legacyEmail = `LEGACY-${legacy.email}`;
    const existing = await prisma.user.create({
      data: { email: legacyEmail, fullName: legacy.fullName, isActive: false },
    });
    await issue({ ...legacy, email: ` ${legacyEmail.toLowerCase()} ` }).expect(409, {
      error: "Uporabnik s tem e-poštnim naslovom že obstaja",
    });
    expect(await prisma.user.findUnique({ where: { email: legacyEmail } })).toEqual(existing);
  });

  it("rejects unknown fields, repeated or nonexistent companies and invalid list queries", async () => {
    const data = invitationData("Neveljavna zahteva");
    const privileged = { ...data, firmRole: "ADMIN" };
    await issue(privileged).expect(400);
    await issue({ ...data, clientIds: [world.clientA.id, world.clientA.id.toUpperCase()] }).expect(
      400,
    );
    await issue({ ...data, clientIds: [world.clientA.id, randomUUID()] }).expect(400);
    await prisma.client.update({ where: { id: world.clientB.id }, data: { isActive: false } });
    try {
      await issue({ ...data, clientIds: [world.clientA.id, world.clientB.id] }).expect(400);
    } finally {
      await prisma.client.update({ where: { id: world.clientB.id }, data: { isActive: true } });
    }
    expect(await prisma.user.findUnique({ where: { email: data.email } })).toBeNull();
    for (const query of ["page=0", "page=1&page=2", "pageSize=501", "unknown=true"]) {
      await request(app)
        .get(`${invitationsPath}?${query}`)
        .set("Authorization", world.auth(world.admin))
        .expect(400);
    }
  });

  it("rolls back user, memberships and invitation if issuance fails before commit", async () => {
    const data = invitationData("Razveljavljeno povabilo");
    const transaction = prisma.$transaction.bind(prisma);
    let createdId: string | undefined;
    const spy = vi
      .spyOn(prisma, "$transaction")
      .mockImplementationOnce(
        (operation: (tx: Prisma.TransactionClient) => Promise<{ userId: string }>) =>
          transaction(async (tx) => {
            const result = await operation(tx);
            createdId = result.userId;
            expect(await tx.clientMembership.count({ where: { userId: createdId } })).toBe(1);
            expect(await tx.userInvitation.count({ where: { userId: createdId } })).toBe(1);
            throw new Error("Synthetic failure before commit");
          }),
      );
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await issue(data).expect(500, { error: "Internal server error" });
      expect(log).toHaveBeenCalledExactlyOnceWith("Invitation API failed");
    } finally {
      spy.mockRestore();
      log.mockRestore();
    }
    expect(createdId).toEqual(expect.any(String));
    expect(await prisma.user.findUnique({ where: { email: data.email } })).toBeNull();
    expect(await prisma.clientMembership.count({ where: { userId: createdId! } })).toBe(0);
    expect(await prisma.userInvitation.count({ where: { userId: createdId! } })).toBe(0);
  });

  it("paginates matching pending invitations, including expired ones, without exposing tokens", async () => {
    const search = randomUUID();
    const first = invitationData(`A Povabljena oseba ${search}`);
    const second = invitationData(`B Povabljena oseba ${search}`);
    const hidden = invitationData(`C Aktivirana oseba ${search}`);
    const a = await issue(first).expect(201);
    const b = await issue(second).expect(201);
    const c = await issue(hidden).expect(201);
    const expiresAt = new Date(Date.now() - 1_000);
    await prisma.userInvitation.update({
      where: { userId: a.body.userId },
      data: { expiresAt },
    });
    await prisma.userInvitation.update({
      where: { userId: c.body.userId },
      data: { consumedAt: new Date(), tokenHash: null },
    });
    const response = await request(app)
      .get(invitationsPath)
      .query({ page: 1, pageSize: 1, search: search.toUpperCase() })
      .set("Authorization", world.auth(world.admin))
      .expect("Cache-Control", "no-store")
      .expect(200);
    expect(response.body).toEqual({
      items: [
        {
          userId: a.body.userId,
          fullName: first.fullName,
          email: first.email,
          expiresAt: expiresAt.toISOString(),
        },
      ],
      total: 2,
      page: 1,
      totalPages: 2,
    });
    const nextPage = await request(app)
      .get(invitationsPath)
      .query({ page: 2, pageSize: 1, search })
      .set("Authorization", world.auth(world.admin))
      .expect(200);
    expect(nextPage.body.items).toEqual([expect.objectContaining({ userId: b.body.userId })]);
    const filtered = await request(app)
      .get(invitationsPath)
      .query({ search: hidden.email })
      .set("Authorization", world.auth(world.admin))
      .expect(200);
    expect(filtered.body).toEqual({ items: [], total: 0, page: 1, totalPages: 0 });
  });

  it("reissues a pending invitation and rejects invalid or nonpending requests", async () => {
    const original = await issue(invitationData("Ponovna izdaja")).expect(201);
    const userId: string = original.body.userId;
    await reissue("invalid").expect(404);
    await reissue(randomUUID()).expect(404);
    await reissue(world.admin.id).expect(409);
    const before = await prisma.userInvitation.findUniqueOrThrow({ where: { userId } });
    await reissue(userId).send({ isActive: true }).expect(400);
    expect(await prisma.userInvitation.findUniqueOrThrow({ where: { userId } })).toEqual(before);
    const renewed = await reissue(userId).expect("Cache-Control", "no-store").expect(200);
    expect(renewed.body).toEqual({
      userId,
      registrationPath: expect.stringMatching(/^\/register#token=[\w-]{43}$/),
      expiresAt: expect.any(String),
    });
    expect(renewed.body.registrationPath).not.toBe(original.body.registrationPath);
    expect(await prisma.clientMembership.count({ where: { userId } })).toBe(1);
  });

  it("persists just one account when two issue requests normalize to the same address", async () => {
    const data = invitationData("Sočasna izdaja");
    const responses = await Promise.all([
      issue(data),
      issue({ ...data, email: ` ${data.email.toUpperCase()} ` }),
    ]);
    expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
    const users = await prisma.user.findMany({
      where: { email: data.email },
      include: { memberships: true, invitation: true },
    });
    expect(users).toEqual([
      expect.objectContaining({
        id: responses.find(({ status }) => status === 201)!.body.userId,
        invitation: expect.objectContaining({ consumedAt: null }),
        memberships: [expect.objectContaining({ clientId: world.clientA.id })],
      }),
    ]);
  });

  it("leaves only the last committed token usable after two concurrent reissues", async () => {
    const data = invitationData("Sočasna ponovna izdaja");
    const original = await issue(data).expect(201);
    const userId: string = original.body.userId;
    const responses = await Promise.all([reissue(userId).expect(200), reissue(userId).expect(200)]);
    const tokens = responses.map(({ body }) => tokenFrom(body.registrationPath));
    expect(new Set([...tokens, tokenFrom(original.body.registrationPath)]).size).toBe(3);
    const stored = await prisma.userInvitation.findUniqueOrThrow({ where: { userId } });
    const winner = tokens.find(
      (token) => createHash("sha256").update(token).digest("hex") === stored.tokenHash,
    );
    expect(winner).toBeDefined();
    const register = (token: string) =>
      request(app).post("/api/auth/register").send({
        token,
        email: data.email,
        fullName: data.fullName,
        password: "sinteticno geslo",
        passwordConfirmation: "sinteticno geslo",
      });
    await register(tokenFrom(original.body.registrationPath)).expect(400);
    await register(tokens.find((token) => token !== winner)!).expect(400);
    await register(winner!).expect(204);
    expect(
      await prisma.user.findUniqueOrThrow({
        where: { id: userId },
        include: { memberships: true, invitation: true },
      }),
    ).toMatchObject({
      isActive: true,
      firmRole: null,
      invitation: { consumedAt: expect.any(Date), tokenHash: null },
      memberships: [expect.objectContaining({ clientId: world.clientA.id })],
    });
  });

  it("returns a conflict if activation commits while a reissue request is in progress", async () => {
    const data = invitationData("Aktivacija pred ponovno izdajo");
    const issued = await issue(data).expect(201);
    const userId: string = issued.body.userId;
    const findUser = prisma.user.findUnique.bind(prisma.user);
    const reissueStarted = Promise.withResolvers<void>();
    const activationCommitted = Promise.withResolvers<void>();
    const authRead = vi.spyOn(prisma.user, "findUnique").mockImplementationOnce(async (args) => {
      reissueStarted.resolve();
      await activationCommitted.promise;
      return findUser(args);
    });
    const pending = reissue(userId).then((response) => response);
    try {
      await reissueStarted.promise;
      await request(app)
        .post("/api/auth/register")
        .send({
          token: tokenFrom(issued.body.registrationPath),
          email: data.email,
          fullName: data.fullName,
          password: "sinteticno geslo",
          passwordConfirmation: "sinteticno geslo",
        })
        .expect(204);
    } finally {
      activationCommitted.resolve();
      authRead.mockRestore();
    }
    expect((await pending).status).toBe(409);
    expect(
      await prisma.user.findUniqueOrThrow({
        where: { id: userId },
        include: { memberships: true, invitation: true },
      }),
    ).toMatchObject({
      isActive: true,
      firmRole: null,
      invitation: { consumedAt: expect.any(Date), tokenHash: null },
      memberships: [expect.objectContaining({ clientId: world.clientA.id })],
    });
  });
});
