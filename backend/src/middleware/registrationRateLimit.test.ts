import request from "supertest";
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { app } from "../app.js";
import { prisma } from "../db.js";
import * as invitations from "../userInvitations.js";

const register = () => request(app).post("/api/auth/register");

beforeEach(async () => {
  await prisma.$executeRaw`UPDATE registration_rate_limit SET attempts_at = '{}' WHERE id = 1`;
});

afterAll(async () => {
  try {
    await prisma.$executeRaw`UPDATE registration_rate_limit SET attempts_at = '{}' WHERE id = 1`;
  } finally {
    await prisma.$disconnect();
  }
});

it("shares exactly 20 slots across concurrent requests with different forwarded addresses", async () => {
  const responses = await Promise.all(
    Array.from({ length: 24 }, (_, index) =>
      register()
        .set("X-Forwarded-For", `192.0.2.${index + 1}`)
        .set("X-Real-IP", `198.51.100.${index + 1}`)
        .send({}),
    ),
  );
  expect(responses.filter(({ status }) => status === 400)).toHaveLength(20);
  const denied = responses.filter(({ status }) => status === 429);
  expect(denied).toHaveLength(4);
  for (const { headers } of denied) {
    expect(Number(headers["retry-after"])).toBeGreaterThanOrEqual(1);
    expect(Number(headers["retry-after"])).toBeLessThanOrEqual(60);
  }

  await register()
    .send({ oversized: "a".repeat(8192) })
    .expect("Cache-Control", "no-store")
    .expect(429);

  const accept = vi.spyOn(invitations, "acceptInvitation");
  try {
    await register()
      .send({
        token: "a".repeat(43),
        fullName: "Test User",
        email: "quota@example.test",
        password: "test-password",
        passwordConfirmation: "test-password",
      })
      .expect(429);
    expect(accept).not.toHaveBeenCalled();
  } finally {
    accept.mockRestore();
  }
});

it("releases expired slots individually based on the database clock", async () => {
  await prisma.$executeRaw`
    UPDATE registration_rate_limit
    SET attempts_at = array_append(
      array_fill(clock_timestamp() - interval '10 seconds', ARRAY[19]),
      clock_timestamp() - interval '60 seconds'
    )
    WHERE id = 1
  `;
  await register()
    .send({ oversized: "a".repeat(8192) })
    .expect(413);
  await register().send({}).expect(429);
});

it("returns 503 before parsing if the database is unavailable", async () => {
  const transaction = vi.spyOn(prisma, "$transaction").mockRejectedValue(new Error("unavailable"));
  try {
    await register()
      .send({ oversized: "a".repeat(8192) })
      .expect("Cache-Control", "no-store")
      .expect(503, { error: "Registracija trenutno ni na voljo" });
  } finally {
    transaction.mockRestore();
  }
});
