-- CreateEnum
CREATE TYPE "draft_skip_reason" AS ENUM ('TOO_LONG', 'RATE_LIMITED', 'NO_TEXT');

-- CreateEnum
CREATE TYPE "draft_status" AS ENUM ('READY', 'FAILED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "job_type" ADD VALUE 'DRAFT_ISSUE';
ALTER TYPE "job_type" ADD VALUE 'POST_DRAFT';

-- AlterTable
ALTER TABLE "jobs" ALTER COLUMN "run_at" SET DEFAULT now();

-- AlterTable
ALTER TABLE "reports" ADD COLUMN     "attachments" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "draft_skip_reason" "draft_skip_reason",
ALTER COLUMN "created_at" SET DEFAULT now();

-- CreateTable
CREATE TABLE "issue_drafts" (
    "id" BIGSERIAL NOT NULL,
    "report_id" BIGINT NOT NULL,
    "status" "draft_status" NOT NULL,
    "content" JSONB,
    "error" TEXT,
    "model" TEXT,
    "prompt_version" TEXT NOT NULL,
    "input_tokens" INTEGER,
    "output_tokens" INTEGER,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT "issue_drafts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "issue_drafts_report_id_key" ON "issue_drafts"("report_id");

-- AddForeignKey
ALTER TABLE "issue_drafts" ADD CONSTRAINT "issue_drafts_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "reports"("id") ON DELETE CASCADE ON UPDATE CASCADE;
