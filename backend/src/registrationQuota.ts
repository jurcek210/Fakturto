import { prisma } from "./db.js";

export async function reserveRegistrationAttempt(): Promise<number | null> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`
      SELECT id FROM registration_rate_limit WHERE id = 1 FOR UPDATE
    `;
    // Read the clock after acquiring the lock so queued requests use their actual admission time.
    const [{ retry_after }] = await tx.$queryRaw<{ retry_after: number | null }[]>`
      WITH quota_time AS (
        SELECT clock_timestamp()::timestamptz(3) AS now
      ), active_attempts AS (
        SELECT now, ARRAY(
          SELECT attempt
          FROM unnest(attempts_at) AS attempt
          WHERE attempt > now - interval '60 seconds'
          ORDER BY attempt
        ) AS attempts
        FROM registration_rate_limit, quota_time
        WHERE id = 1
      ), admitted AS (
        UPDATE registration_rate_limit
        SET attempts_at = array_append(attempts, now)
        FROM active_attempts
        WHERE id = 1 AND cardinality(attempts) < 20
        RETURNING id
      )
      SELECT CASE WHEN EXISTS (SELECT FROM admitted) THEN NULL
        ELSE ceil(extract(epoch FROM attempts[1] + interval '60 seconds' - now))::int
        END AS retry_after
      FROM active_attempts
    `;
    return retry_after;
  });
}
