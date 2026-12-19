import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import EmbeddedPostgres from "embedded-postgres";

if (!process.send) throw new Error("Zaženi prek Playwrighta.");
const stopped = once(process, "disconnect");
const host = "127.0.0.1";
const secret = () => randomBytes(32).toString("hex");
const frontend = createRequire(resolve("../frontend/package.json"));

async function freePort() {
  const socket = createServer().listen(0, host);
  await once(socket, "listening");
  const address = socket.address();
  socket.close();
  if (!address || typeof address === "string")
    throw new Error("Ni prostih vrat.");
  return address.port;
}

async function check(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(url + " HTTP " + response.status);
  await response.text();
}

const port = await freePort();
const dir = await mkdtemp(join(tmpdir(), "fakturto-e2e-"));
const password = secret();
const db = new EmbeddedPostgres({
  databaseDir: join(dir, "pg"),
  port,
  password,
  user: "postgres",
  authMethod: "scram-sha-256",
  initdbFlags: ["--locale=C", "--encoding=UTF8"],
  postgresFlags: ["-h", host],
  onLog: () => {},
});
const cleanup: Array<() => Promise<unknown>> = [
  () => rm(dir, { recursive: true, force: true, maxRetries: 5 }),
];

try {
  await db.initialise();
  await db.start();
  cleanup.push(() => db.stop());
  const connection = db.getPgClient("postgres", host);
  await connection.connect();
  try {
    await connection.query("CREATE DATABASE fakturto_e2e");
  } finally {
    await connection.end();
  }
  const url = `postgresql://postgres:${password}@${host}:${port}/fakturto_e2e`;
  Object.assign(process.env, {
    NODE_ENV: "test",
    DATABASE_URL: url,
    FAKTURTO_E2E_URL: url,
    JWT_SECRET: secret(),
    UPLOAD_DIR: join(dir, "uploads"),
  });
  for (const args of [["generate"], ["migrate", "deploy"]]) {
    execFileSync(
      process.execPath,
      [
        resolve("../backend/node_modules/prisma/build/index.js"),
        ...args,
        "--config",
        "prisma.config.ts",
      ],
      { stdio: "inherit" },
    );
  }
  // Import the application only after binding it to this temporary cluster.
  const { prisma } = await import("../backend/src/db.js");
  cleanup.push(() => prisma.$disconnect());
  const { prepareFixtures } = await import("./fixtures.js");
  const loginPassword = secret();
  await prepareFixtures(loginPassword, process.argv[2]);
  const { app } = await import("../backend/src/app.js");
  const api = app.listen(0, host);
  await once(api, "listening");
  cleanup.push(async () => {
    const closed = once(api, "close");
    api.close();
    api.closeAllConnections();
    await closed;
  });
  const address = api.address();
  if (!address || typeof address === "string")
    throw new Error("API ni dosegljiv.");
  const target = `http://${host}:${address.port}`;
  await check(target + "/health");

  const vite: typeof import("../frontend/node_modules/vite/dist/node/index.js") =
    frontend("vite");
  const web = await vite.createServer({
    root: resolve("../frontend"),
    envDir: false,
    cacheDir: join(dir, "vite"),
    server: {
      watch: null,
      hmr: false,
      host,
      port: await freePort(),
      strictPort: true,
      proxy: { "/api": target },
    },
  });
  cleanup.push(() => web.close());
  await web.listen();
  const origin = web.resolvedUrls!.local[0];
  await check(new URL("/login", origin).href);

  if (process.connected) process.send({ origin, password: loginPassword });
  await stopped;
} finally {
  for (const close of cleanup.reverse()) {
    await close().catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
  }
}
