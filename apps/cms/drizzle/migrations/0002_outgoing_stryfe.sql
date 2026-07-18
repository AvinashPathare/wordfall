ALTER TABLE "publishes" ALTER COLUMN "content_version" SET DATA TYPE integer;--> statement-breakpoint
ALTER TABLE "publishes" ALTER COLUMN "content_version" DROP DEFAULT;--> statement-breakpoint
DROP SEQUENCE IF EXISTS "public"."publishes_content_version_seq";
