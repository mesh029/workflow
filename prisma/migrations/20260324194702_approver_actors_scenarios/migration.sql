-- CreateTable
CREATE TABLE "dynamic"."ApproverActor" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "company" TEXT NOT NULL,
    "employeeType" TEXT NOT NULL,
    "roleId" UUID NOT NULL,
    "locationId" UUID NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ApproverActor_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ApproverActor_company_employeeType_roleId_locationId_active_idx" ON "dynamic"."ApproverActor"("company", "employeeType", "roleId", "locationId", "active");
