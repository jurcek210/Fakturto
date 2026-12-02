CREATE TABLE "registration_rate_limit" (
    "id" INTEGER PRIMARY KEY CHECK ("id" = 1),
    "attempts_at" TIMESTAMPTZ(3)[] NOT NULL CHECK (cardinality("attempts_at") <= 20)
);

INSERT INTO "registration_rate_limit" ("id", "attempts_at") VALUES (1, ARRAY[]::TIMESTAMPTZ(3)[]);
