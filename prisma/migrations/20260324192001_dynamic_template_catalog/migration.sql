-- CreateEnum
CREATE TYPE "dynamic"."WorkflowTemplateStatus" AS ENUM ('DRAFT', 'ACTIVE', 'DEPRECATED');

-- CreateEnum
CREATE TYPE "dynamic"."WorkflowStrategy" AS ENUM ('MANAGER', 'ROLE', 'PERMISSION', 'COMBINED');

-- CreateEnum
CREATE TYPE "dynamic"."WorkflowLocationScope" AS ENUM ('SAME', 'ALL');

-- CreateEnum
CREATE TYPE "dynamic"."WorkflowInstanceStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED', 'DECLINED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "dynamic"."WorkflowDecisionStatus" AS ENUM ('PENDING', 'APPROVED', 'DECLINED');

-- CreateTable
CREATE TABLE "dynamic"."WorkflowTemplate" (
    "id" UUID NOT NULL,
    "resourceType" TEXT NOT NULL,
    "locationId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "dynamic"."WorkflowTemplateStatus" NOT NULL DEFAULT 'DRAFT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkflowTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dynamic"."ResourceType" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ResourceType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dynamic"."ApprovalRole" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ApprovalRole_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dynamic"."OrgLocation" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrgLocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dynamic"."WorkflowStep" (
    "id" UUID NOT NULL,
    "templateId" UUID NOT NULL,
    "stepOrder" INTEGER NOT NULL,
    "requiredPermissionId" UUID NOT NULL,
    "strategy" "dynamic"."WorkflowStrategy" NOT NULL,
    "requiredRoles" UUID[],
    "locationScope" "dynamic"."WorkflowLocationScope" NOT NULL DEFAULT 'SAME',
    "allowDecline" BOOLEAN NOT NULL DEFAULT true,
    "allowAdjust" BOOLEAN NOT NULL DEFAULT false,
    "outputSchema" JSONB,
    "routingRules" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkflowStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dynamic"."WorkflowInstance" (
    "id" UUID NOT NULL,
    "templateId" UUID NOT NULL,
    "resourceId" UUID NOT NULL,
    "status" "dynamic"."WorkflowInstanceStatus" NOT NULL DEFAULT 'DRAFT',
    "currentStepOrder" INTEGER,
    "createdById" UUID NOT NULL,
    "supersedesWorkflowInstance" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "WorkflowInstance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dynamic"."WorkflowAuditEvent" (
    "id" UUID NOT NULL,
    "workflowId" UUID NOT NULL,
    "actorId" UUID,
    "stepOrder" INTEGER,
    "action" TEXT NOT NULL,
    "reasonCode" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkflowAuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dynamic"."WorkflowStepInstance" (
    "id" UUID NOT NULL,
    "workflowId" UUID NOT NULL,
    "stepId" UUID NOT NULL,
    "status" "dynamic"."WorkflowDecisionStatus" NOT NULL DEFAULT 'PENDING',
    "actedById" UUID,
    "actedAt" TIMESTAMP(3),
    "comment" TEXT,
    "signature" TEXT,
    "outputs" JSONB,
    "outputSchemaSnapshot" JSONB,
    "evaluatedRuleIds" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkflowStepInstance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dynamic"."IdempotencyRecord" (
    "id" UUID NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "command" TEXT NOT NULL,
    "resourceId" UUID NOT NULL,
    "status" TEXT NOT NULL,
    "responseHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IdempotencyRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WorkflowTemplate_resourceType_locationId_status_idx" ON "dynamic"."WorkflowTemplate"("resourceType", "locationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "WorkflowTemplate_resourceType_locationId_version_key" ON "dynamic"."WorkflowTemplate"("resourceType", "locationId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "ResourceType_name_key" ON "dynamic"."ResourceType"("name");

-- CreateIndex
CREATE UNIQUE INDEX "ApprovalRole_name_key" ON "dynamic"."ApprovalRole"("name");

-- CreateIndex
CREATE UNIQUE INDEX "OrgLocation_name_key" ON "dynamic"."OrgLocation"("name");

-- CreateIndex
CREATE INDEX "WorkflowStep_requiredPermissionId_idx" ON "dynamic"."WorkflowStep"("requiredPermissionId");

-- CreateIndex
CREATE UNIQUE INDEX "WorkflowStep_templateId_stepOrder_key" ON "dynamic"."WorkflowStep"("templateId", "stepOrder");

-- CreateIndex
CREATE INDEX "WorkflowInstance_status_currentStepOrder_idx" ON "dynamic"."WorkflowInstance"("status", "currentStepOrder");

-- CreateIndex
CREATE INDEX "WorkflowAuditEvent_workflowId_createdAt_idx" ON "dynamic"."WorkflowAuditEvent"("workflowId", "createdAt");

-- CreateIndex
CREATE INDEX "WorkflowStepInstance_workflowId_stepId_status_idx" ON "dynamic"."WorkflowStepInstance"("workflowId", "stepId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "IdempotencyRecord_idempotencyKey_command_resourceId_key" ON "dynamic"."IdempotencyRecord"("idempotencyKey", "command", "resourceId");

-- AddForeignKey
ALTER TABLE "dynamic"."WorkflowStep" ADD CONSTRAINT "WorkflowStep_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "dynamic"."WorkflowTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dynamic"."WorkflowInstance" ADD CONSTRAINT "WorkflowInstance_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "dynamic"."WorkflowTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dynamic"."WorkflowAuditEvent" ADD CONSTRAINT "WorkflowAuditEvent_workflowId_fkey" FOREIGN KEY ("workflowId") REFERENCES "dynamic"."WorkflowInstance"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dynamic"."WorkflowStepInstance" ADD CONSTRAINT "WorkflowStepInstance_workflowId_fkey" FOREIGN KEY ("workflowId") REFERENCES "dynamic"."WorkflowInstance"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dynamic"."WorkflowStepInstance" ADD CONSTRAINT "WorkflowStepInstance_stepId_fkey" FOREIGN KEY ("stepId") REFERENCES "dynamic"."WorkflowStep"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
