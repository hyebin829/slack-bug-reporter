-- CreateEnum
CREATE TYPE "report_status" AS ENUM ('RECEIVED');

-- CreateTable
CREATE TABLE "reports" (
    "id" BIGSERIAL NOT NULL,
    "slack_channel_id" TEXT NOT NULL,
    "slack_message_ts" TEXT NOT NULL,
    "slack_user_id" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "status" "report_status" NOT NULL DEFAULT 'RECEIVED',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "reports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "reports_slack_channel_id_slack_message_ts_key" ON "reports"("slack_channel_id", "slack_message_ts");
