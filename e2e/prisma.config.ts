// The standard Prisma config also loads the development environment.
const url = process.env.FAKTURTO_E2E_URL;
if (
  !url ||
  !/^postgresql:\/\/postgres:[a-f0-9]+@127\.0\.0\.1:\d+\/fakturto_e2e$/.test(
    url,
  )
) {
  throw new Error("Manjka povezava z začasno bazo E2E.");
}
export default {
  schema: "../backend/prisma/schema.prisma",
  migrations: { path: "../backend/prisma/migrations" },
  datasource: { url },
};
