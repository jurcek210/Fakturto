BEGIN;

LOCK TABLE "users" IN SHARE MODE;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM "users"
        GROUP BY lower(btrim("email"))
        HAVING count(*) > 1
    ) THEN
        RAISE EXCEPTION 'Duplicate normalized user emails must be resolved before applying this migration';
    END IF;
END;
$$;

CREATE UNIQUE INDEX "users_normalized_email_key" ON "users" (lower(btrim("email")));

ALTER TABLE "users" ALTER COLUMN "password_hash" DROP NOT NULL;

CREATE TABLE "user_invitations" (
    "user_id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "token_hash" CHAR(64),
    "issued_at" TIMESTAMPTZ NOT NULL,
    "expires_at" TIMESTAMPTZ NOT NULL,
    "consumed_at" TIMESTAMPTZ,

    CONSTRAINT "user_invitations_pkey" PRIMARY KEY ("user_id"),
    CONSTRAINT "user_invitations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "user_invitations_token_hash_key" ON "user_invitations" ("token_hash");

COMMIT;
