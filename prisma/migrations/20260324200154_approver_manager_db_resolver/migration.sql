-- DropIndex
DROP INDEX "dynamic"."ApproverActor_company_employeeType_roleId_locationId_active_idx";

-- AlterTable
ALTER TABLE "dynamic"."ApproverActor" ADD COLUMN     "managerId" UUID;

-- CreateIndex
CREATE INDEX "ApproverActor_company_employeeType_roleId_locationId_active_idx" ON "dynamic"."ApproverActor"("company", "employeeType", "roleId", "locationId", "active", "managerId");
