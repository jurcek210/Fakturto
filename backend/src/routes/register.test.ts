import { randomUUID } from "node:crypto";
import argon2 from "argon2";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { app } from "../app.js";
import { prisma } from "../db.js";
import { deleteFile } from "../storage.js";
import { createWorld, type World } from "../test/fixtures.js";
import { issueInvitation, reissueInvitation } from "../userInvitations.js";
import { INVALID_INVITATION, INVALID_LOGIN } from "./auth.js";

// The limiter integration suite owns the shared PostgreSQL quota.
vi.mock("../registrationQuota.js", () => ({ reserveRegistrationAttempt: async () => null }));

const register = () => request(app).post("/api/auth/register");
const userIds: string[] = [];
let world: World;

beforeAll(async () => {
  world = await createWorld();
});

afterAll(async () => {
  try {
    const where = { userId: { in: userIds } };
    await prisma.refreshToken.deleteMany({ where });
    await prisma.clientMembership.deleteMany({ where });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await world?.cleanup();
  } finally {
    await prisma.$disconnect();
  }
});

const tokenFrom = (path: string) => new URLSearchParams(path.split("#")[1]).get("token")!;

async function invite() {
  const email = `invitation-${randomUUID()}@example.test`;
  const { userId, registrationPath } = await issueInvitation(
    { id: world.admin.id, role: "ADMIN" },
    { fullName: "Začetno ime", email, clientIds: [world.clientA.id] },
  );
  userIds.push(userId);
  return {
    userId,
    body: {
      token: tokenFrom(registrationPath),
      fullName: "  Novo ime  ",
      email: ` ${email.toUpperCase()} `,
      password: " 12345678 ",
      passwordConfirmation: " 12345678 ",
    },
  };
}

describe("POST /api/auth/register", () => {
  it("rejects unsupported, malformed and oversized JSON bodies", async () => {
    await register()
      .type("text/plain")
      .send("neveljavno")
      .expect("Cache-Control", "no-store")
      .expect(415);
    await register().type("json").send('{"password":').expect(400);
    await register()
      .send({ fullName: "a".repeat(4096) })
      .expect(413);
  });

  it("rejects invalid fields and self-assigned privileges without consuming an invitation", async () => {
    const { userId, body } = await invite();
    for (const [field, value] of [
      ["fullName", " "],
      ["email", "invalid"],
      ["password", "short"],
      ["passwordConfirmation", "different password"],
      ["token", undefined],
    ] as const) {
      const response = await register()
        .send({ ...body, [field]: value })
        .expect(400);
      expect(response.body.details[field]).toEqual(expect.any(Array));
    }
    await register()
      .send({ ...body, firmRole: "ADMIN", clientIds: [world.clientB.id] })
      .expect(400);
    expect(
      await prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { invitation: true } }),
    ).toMatchObject({ isActive: false, passwordHash: null, invitation: { consumedAt: null } });
  });

  it("gives one response for unknown, wrong-email, expired and replaced invitations", async () => {
    const { userId, body } = await invite();
    const expected = { error: INVALID_INVITATION };
    await register()
      .send({ ...body, token: "a".repeat(43) })
      .expect(400, expected);
    await register()
      .send({ ...body, email: "wrong@example.test" })
      .expect(400, expected);
    await prisma.userInvitation.update({ where: { userId }, data: { expiresAt: new Date() } });
    await register().send(body).expect(400, expected);
    const renewed = await reissueInvitation(userId);
    await register().send(body).expect(400, expected);
    await register()
      .send({ ...body, token: tokenFrom(renewed.registrationPath) })
      .expect(204);
  });

  it("rejects login before activation and uses the new password only after activation", async () => {
    const { userId, body } = await invite();
    const login = (password: string) =>
      request(app).post("/api/auth/login").send({ email: body.email, password });

    const before = await login(body.password).expect(401, { error: INVALID_LOGIN });
    expect(before.headers["set-cookie"]).toBeUndefined();
    const activated = await register().send(body).expect("Cache-Control", "no-store").expect(204);
    expect(activated.text).toBe("");
    expect(activated.headers["set-cookie"]).toBeUndefined();
    expect(await prisma.refreshToken.count({ where: { userId } })).toBe(0);
    await register().send(body).expect(400, { error: INVALID_INVITATION });

    const user = await prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: { memberships: true, invitation: true },
    });
    expect(user).toMatchObject({
      isActive: true,
      fullName: "Novo ime",
      firmRole: null,
      memberships: [expect.objectContaining({ clientId: world.clientA.id })],
      invitation: { tokenHash: null, consumedAt: expect.any(Date) },
    });
    expect(await argon2.verify(user.passwordHash!, body.password)).toBe(true);
    await login(body.password.trim()).expect(401, { error: INVALID_LOGIN });
    const loggedIn = await login(body.password).expect(200);
    expect(loggedIn.headers["set-cookie"]).toEqual([expect.stringMatching(/^refresh_token=/)]);
    expect(loggedIn.body).toEqual({
      accessToken: expect.any(String),
      user: {
        id: userId,
        email: body.email.trim().toLowerCase(),
        fullName: "Novo ime",
        firmRole: null,
      },
    });
    await prisma.user.update({ where: { id: userId }, data: { isActive: false } });
    await login(body.password).expect(401, { error: INVALID_LOGIN });
    await register().send(body).expect(400, { error: INVALID_INVITATION });
    await request(app)
      .post(`/api/users/${userId}/invitations/reissue`)
      .set("Authorization", world.auth(world.admin))
      .expect(409);
  });

  it("limits an activated user to the assigned company's invoices, documents and uploads", async () => {
    const { userId, body } = await invite();
    await register().send(body).expect(204);
    const login = await request(app)
      .post("/api/auth/login")
      .send({ email: body.email, password: body.password })
      .expect(200);
    const auth = `Bearer ${login.body.accessToken}`;
    const adminAuth = world.auth(world.admin);
    const pdf = Buffer.from("%PDF-1.4\n% synthetic invoice\n");
    const upload = (token: string, clientId: string) =>
      request(app)
        .post("/api/invoices")
        .set("Authorization", token)
        .field("clientId", clientId)
        .attach("file", pdf, { filename: "test.pdf", contentType: "application/pdf" });

    const foreign = await upload(adminAuth, world.clientB.id).expect(201);
    const doc = await prisma.document.findFirstOrThrow({ where: { invoiceId: foreign.body.id } });
    const downloadPath = `/api/invoices/${foreign.body.id}/documents/${doc.id}/file`;
    try {
      await request(app).get(downloadPath).set("Authorization", adminAuth).expect(200);
      const list = await request(app).get("/api/invoices").set("Authorization", auth).expect(200);
      expect(list.body.items.map(({ id }: { id: string }) => id)).toEqual([world.invoiceA.id]);
      const scoped = await request(app)
        .get("/api/invoices")
        .query({ clientId: world.clientB.id })
        .set("Authorization", auth)
        .expect(200);
      expect(scoped.body.items).toEqual([]);
      await request(app)
        .get(`/api/invoices/${foreign.body.id}`)
        .set("Authorization", auth)
        .expect(404);
      await request(app).get(downloadPath).set("Authorization", auth).expect(404);
      await upload(auth, world.clientB.id).expect(404);
      expect(await prisma.invoice.count({ where: { uploadedById: userId } })).toBe(0);
      expect(await prisma.document.count({ where: { uploadedById: userId } })).toBe(0);
    } finally {
      await deleteFile(doc.storageKey);
    }
  });
});
