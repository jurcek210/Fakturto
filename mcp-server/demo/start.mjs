import { execFileSync } from "node:child_process";
import console from "node:console";
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import process from "node:process";
import { URL } from "node:url";

const requireBackend = createRequire(new URL("../../backend/package.json", import.meta.url));
const { Client } = requireBackend("pg");
const argon2 = requireBackend("argon2");

const database = "fakturto_registration_t01";
const databaseUser = "fakturto_test";
const container = "fakturto-agent-test-db";
const host = "127.0.0.1";
const databasePort = 55432;
const apiPort = 3100;

async function prepareDemo() {
  const dbPassword = process.env.FAKTURTO_DEMO_DB_PASSWORD;
  const accountPassword = process.env.FAKTURTO_DEMO_ACCOUNT_PASSWORD;
  delete process.env.FAKTURTO_DEMO_DB_PASSWORD;
  delete process.env.FAKTURTO_DEMO_ACCOUNT_PASSWORD;
  if (!dbPassword || !accountPassword || accountPassword.length < 12) {
    console.error("Vnesite geslo testne baze in geslo računa z vsaj 12 znaki.");
    return false;
  }

  let publishedPorts;
  try {
    publishedPorts = execFileSync("docker", ["port", container, "5432/tcp"], { encoding: "utf8" });
  } catch {
    console.error("Objavljenih vrat namenskega kontejnerja Docker ni bilo mogoče potrditi.");
    return false;
  }
  if (!publishedPorts.split(/\r?\n/).some((line) => /^(127\.0\.0\.1|0\.0\.0\.0):55432$/.test(line))) {
    console.error("Namenski kontejner nima pričakovane povezave na vrata 55432.");
    return false;
  }

  const connectionString = `postgresql://${databaseUser}:${encodeURIComponent(dbPassword)}@${host}:${databasePort}/${database}`;
  const client = new Client({
    host, port: databasePort, database, user: databaseUser, password: dbPassword,
    connectionTimeoutMillis: 5_000,
  });
  const suffix = randomUUID();
  const email = `mcp-${suffix}@fakturto.test`;
  const accountId = randomUUID();
  const clientId = randomUUID();
  const invoiceId = randomUUID();
  const invoiceNumber = `MCP-DEMO-${suffix}`;

  try {
    await client.connect();
    const { rows: [identity] } = await client.query(`
      SELECT current_database() AS db, current_user AS role, session_user AS login,
             current_setting('server_version_num')::int AS version
    `);
    if (identity?.db !== database || identity.role !== databaseUser || identity.login !== databaseUser
      || identity.version < 170000 || identity.version >= 180000) {
      console.error("Povezava ne ustreza pričakovani testni bazi, vlogi ali različici PostgreSQL.");
      return false;
    }
    console.log(`Potrjena testna baza ${database}, vloga ${databaseUser}, PostgreSQL ${identity.version}.`);

    process.env.DATABASE_URL = connectionString;
    process.env.NODE_ENV = "test";
    process.env.PORT = String(apiPort);
    process.env.JWT_SECRET = randomBytes(32).toString("hex");
    process.env.UPLOAD_DIR = mkdtempSync(join(tmpdir(), "fakturto-mcp-demo-"));

    const { app } = await import("../../backend/dist/app.js");
    const server = app.listen(apiPort, host);
    try {
      await once(server, "listening");
      const hash = await argon2.hash(accountPassword);
      await client.query("BEGIN");
      await client.query(`
        INSERT INTO public.users (id, email, password_hash, full_name, firm_role, is_active, updated_at)
        VALUES ($1, $2, $3, 'MCP Demo', 'ACCOUNTANT', true, now())
      `, [accountId, email, hash]);
      await client.query(`
        INSERT INTO public.clients (id, name, tax_number, address, iban, slug, updated_at)
        VALUES ($1, 'Sintetična stranka MCP', $2, 'Primer 1', 'SI56000000000000000', $3, now())
      `, [clientId, String(randomInt(10_000_000, 100_000_000)), `mcp-demo-${suffix}`]);
      await client.query(`
        INSERT INTO public.accountant_assignments (id, accountant_id, client_id, updated_at)
        VALUES ($1, $2, $3, now())
      `, [randomUUID(), accountId, clientId]);
      await client.query(`
        INSERT INTO public.invoices (id, client_id, uploaded_by_id, status, issuer_name, issuer_iban,
                              invoice_number, issue_date, due_date, amount, currency, updated_at)
        VALUES ($1, $2, $3, 'READY_FOR_PAYMENT', 'Sintetični izdajatelj',
                'SI56000000000000000', $4, CURRENT_DATE, CURRENT_DATE + 14, 42.00, 'EUR', now())
      `, [invoiceId, clientId, accountId, invoiceNumber]);
      await client.query("COMMIT");
      console.log(`FAKTURTO_API_URL=http://${host}:${apiPort}`);
      console.log(`FAKTURTO_EMAIL=${email}`);
      console.log(`clientId=${clientId}\ninvoiceId=${invoiceId}\ninvoiceNumber=${invoiceNumber}`);
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      server.close();
      throw error;
    }
  } finally {
    await client.end();
  }
  return true;
}

try {
  if (!await prepareDemo()) process.exitCode = 1;
} catch {
  console.error("Priprava ni uspela. Preverite testno geslo, obstoječe migracije, gradnjo zaledja in vrata 3100.");
  process.exitCode = 1;
}
