-- Back step for migrations/0007_research_kind.sql. Run it by hand, in one
-- transaction, with the same DATABASE_URL as the migration:
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f rollback/0007_research_kind.sql
--
-- or, on the Mac Mini, inside the database container:
--
--   docker exec -i dashboard-db psql -U dashboard -d dashboard \
--     -v ON_ERROR_STOP=1 < rollback/0007_research_kind.sql
--
-- Postgres cannot drop one value from an enum, so this builds item_kind again
-- without 'research'. Each research item becomes a work item tagged
-- 'research', gets a new revision, and records the change in its history, so
-- nothing is lost and running the forward step again can find them.
--
-- The last statement removes 0007 from Drizzle's record of applied
-- migrations, so migrate.ts applies it again on its next run. 1796557863444
-- is the "when" of 0007_research_kind in migrations/meta/_journal.json.
--
-- Stop every writer (tasks-server, gh-events) before running it, and deploy
-- code that does not know 'research' before starting them again: a writer
-- that still sends 'research' is refused by the database after this step.

BEGIN;

INSERT INTO "item_history" ("item_id", "kind", "on", "at", "by", "from", "to")
SELECT "id", 'edited', CURRENT_DATE, now(), 'rollback-0007', 'research', 'work'
FROM "dashboard_item"
WHERE "kind" = 'research';

UPDATE "dashboard_item"
SET "kind" = 'work',
    "tags" = CASE
      WHEN 'research' = ANY ("tags") THEN "tags"
      ELSE array_append("tags", 'research')
    END,
    "revision" = "revision" + 1,
    "updated_at" = now()
WHERE "kind" = 'research';

ALTER TYPE "public"."item_kind" RENAME TO "item_kind_with_research";
CREATE TYPE "public"."item_kind" AS ENUM ('work', 'admin');
ALTER TABLE "dashboard_item"
  ALTER COLUMN "kind" TYPE "public"."item_kind"
  USING "kind"::text::"public"."item_kind";
DROP TYPE "public"."item_kind_with_research";

DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1796557863444;

COMMIT;
