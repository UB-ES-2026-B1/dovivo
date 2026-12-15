-- AlterTable
ALTER TABLE "SavedSearch" ADD COLUMN     "lastAlertedPropertyId" TEXT;

-- CreateIndex
CREATE INDEX "SavedSearch_alertsEnabled_id_idx" ON "SavedSearch"("alertsEnabled", "id");
