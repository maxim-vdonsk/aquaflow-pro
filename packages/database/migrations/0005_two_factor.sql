-- v4: Better Auth twoFactor plugin (TOTP secret + backup-code hashes).
-- Applied manually with psql (the drizzle journal is out of sync since 0002,
-- older migrations were applied by hand). Idempotent: safe to re-run.
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "two_factor_enabled" boolean DEFAULT false;

CREATE TABLE IF NOT EXISTS "two_factor" (
  "id" text PRIMARY KEY NOT NULL,
  "secret" text NOT NULL,
  "backup_codes" text NOT NULL,
  "user_id" text NOT NULL,
  "verified" boolean DEFAULT true,
  "failed_verification_count" integer DEFAULT 0,
  "locked_until" timestamp
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'two_factor_user_id_user_id_fk') THEN
    ALTER TABLE "two_factor"
      ADD CONSTRAINT "two_factor_user_id_user_id_fk"
      FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE cascade;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "two_factor_userId_idx" ON "two_factor" ("user_id");
CREATE INDEX IF NOT EXISTS "two_factor_secret_idx" ON "two_factor" ("secret");

-- Rollback (emergency only):
--   DROP TABLE IF EXISTS "two_factor";
--   ALTER TABLE "user" DROP COLUMN IF EXISTS "two_factor_enabled";
