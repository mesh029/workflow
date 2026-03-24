import {
  Prisma,
  WorkflowDecisionStatus,
  WorkflowInstanceStatus,
  WorkflowTemplateStatus,
} from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  AuthPolicyEngineStub,
  type AuthPolicyEngine,
} from "@/modules/auth/policy/auth-policy-engine";
import {
  WorkflowPolicyEngineDb,
  type WorkflowPolicyEngine,
} from "@/modules/workflow/policy/workflow-policy-engine";
import type {
  ApproveWorkflowBody,
  DeclineWorkflowBody,
  ResolveWorkflowBody,
  SubmitWorkflowBody,
} from "@/modules/workflow/contracts/workflow-command.contract";
import { validateStepOutputs } from "@/modules/workflow/rules/output-schema-validator";
import { evaluateRoutingRules } from "@/modules/workflow/rules/routing-evaluator";
import { withSpan } from "@/lib/tracing";

class WorkflowCommandError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly statusCode: number,
  ) {
    super(message);
  }
}

function fail(code: string, message: string, statusCode: number): never {
  throw new WorkflowCommandError(message, code, statusCode);
}

function parseStoredResponse(responseHash: string) {
  try {
    return JSON.parse(responseHash) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function getStepOrderById(steps: Array<{ id: string; stepOrder: number }>, stepId: string): number | null {
  const step = steps.find((candidate) => candidate.id === stepId);
  return step?.stepOrder ?? null;
}

export class WorkflowCommandService {
  constructor(
    private readonly db: unknown = prisma,
    private readonly authEngine: AuthPolicyEngine = new AuthPolicyEngineStub(),
    private readonly workflowPolicy: WorkflowPolicyEngine = new WorkflowPolicyEngineDb(),
  ) {}

  async submit(input: SubmitWorkflowBody) {
    return withSpan(
      "workflow.service.submit",
      { templateId: input.templateId, resourceId: input.resourceId, actorId: input.actorId },
      async () => {
    const db = this.db as typeof prisma;
    const template = await db.workflowTemplate.findFirst({
      where: {
        id: input.templateId,
        status: WorkflowTemplateStatus.ACTIVE,
      },
      include: {
        steps: {
          orderBy: {
            stepOrder: "asc",
          },
        },
      },
    });

    if (!template) {
      fail("TEMPLATE_NOT_FOUND", "Active workflow template not found.", 404);
    }

    const firstStep = template.steps[0];

    if (!firstStep) {
      fail("TEMPLATE_NO_STEPS", "Template has no steps configured.", 400);
    }

    const auth = await this.authEngine.canAct({
      actorId: input.actorId,
      requiredPermissionId: firstStep.requiredPermissionId,
      locationId: template.locationId,
      action: "submit",
      workflowContext: {
        templateId: template.id,
        stepOrder: firstStep.stepOrder,
      },
    });

    if (!auth.authorized) {
      fail("AUTH_DENIED", `Submit denied: ${auth.reasonCode}`, 403);
    }

    const instance = await db.$transaction(async (tx) => {
      const created = await tx.workflowInstance.create({
        data: {
          templateId: template.id,
          resourceId: input.resourceId,
          status: WorkflowInstanceStatus.SUBMITTED,
          currentStepOrder: firstStep.stepOrder,
          createdById: input.actorId,
        },
      });

      await tx.workflowStepInstance.create({
        data: {
          workflowId: created.id,
          stepId: firstStep.id,
          status: WorkflowDecisionStatus.PENDING,
          outputSchemaSnapshot: firstStep.outputSchema as Prisma.InputJsonValue | undefined,
        },
      });

      await tx.workflowAuditEvent.create({
        data: {
          workflowId: created.id,
          actorId: input.actorId,
          stepOrder: firstStep.stepOrder,
          action: "WORKFLOW_SUBMITTED",
          reasonCode: "SUBMIT",
          metadata: {
            templateId: template.id,
            resourceId: input.resourceId,
          },
        },
      });

      return created;
    });

    return {
      workflowInstanceId: instance.id,
      status: instance.status,
      currentStepOrder: instance.currentStepOrder,
    };
      },
    );
  }

  async resolve(input: ResolveWorkflowBody) {
    return withSpan(
      "workflow.service.resolve",
      { workflowInstanceId: input.workflowInstanceId, actorId: input.actorId },
      async () => {
    const db = this.db as typeof prisma;
    const instance = await db.workflowInstance.findUnique({
      where: { id: input.workflowInstanceId },
      include: {
        template: {
          include: {
            steps: true,
          },
        },
      },
    });

    if (!instance) {
      fail("WORKFLOW_NOT_FOUND", "Workflow instance not found.", 404);
    }

    if (instance.currentStepOrder === null) {
      fail("WORKFLOW_TERMINAL", "Workflow is already in a terminal state.", 409);
    }

    const currentStep = instance.template.steps.find(
      (step) => step.stepOrder === instance.currentStepOrder,
    );

    if (!currentStep) {
      fail("STEP_NOT_FOUND", "Current workflow step is missing.", 500);
    }

    const auth = await this.authEngine.canAct({
      actorId: input.actorId,
      requiredPermissionId: currentStep.requiredPermissionId,
      locationId: instance.template.locationId,
      action: "resolve",
      workflowContext: {
        workflowInstanceId: instance.id,
        stepOrder: currentStep.stepOrder,
      },
    });

    if (!auth.authorized) {
      fail("AUTH_DENIED", `Resolve denied: ${auth.reasonCode}`, 403);
    }

    const submitter = await db.approverActor.findUnique({
      where: { id: instance.createdById },
      select: { managerId: true },
    });

    const managerActorIdFromDb =
      typeof submitter?.managerId === "string" ? submitter.managerId : undefined;

    const candidates = await this.workflowPolicy.resolveEligibleActors({
      requiredPermissionId: currentStep.requiredPermissionId,
      locationId: instance.template.locationId,
      strategy: currentStep.strategy.toLowerCase() as
        | "manager"
        | "role"
        | "permission"
        | "combined",
      requiredRoles: currentStep.requiredRoles,
      workflowContext: {
        workflowInstanceId: instance.id,
        stepOrder: currentStep.stepOrder,
        managerActorId: input.managerActorId ?? managerActorIdFromDb,
        locationScope: currentStep.locationScope.toLowerCase(),
      },
    });

    const batchDecisions = await this.authEngine.batchCanAct(
      candidates.actorIds.map((actorId) => ({
        actorId,
        requiredPermissionId: currentStep.requiredPermissionId,
        locationId: instance.template.locationId,
        action: "resolve",
        workflowContext: {
          workflowInstanceId: instance.id,
          stepOrder: currentStep.stepOrder,
          locationScope: currentStep.locationScope.toLowerCase(),
          actorLocationId: input.candidateLocationByActorId[actorId],
        },
      })),
    );

    const eligibleActors = candidates.actorIds.filter(
      (_actorId, index) => batchDecisions[index]?.authorized,
    );
    const evaluatedRuleIds = Array.isArray(candidates.metadata?.evaluatedRuleIds)
      ? (candidates.metadata.evaluatedRuleIds as string[])
      : [];

    await db.workflowStepInstance.updateMany({
      where: {
        workflowId: instance.id,
        stepId: currentStep.id,
        status: WorkflowDecisionStatus.PENDING,
      },
      data: {
        evaluatedRuleIds,
      },
    });

    return {
      workflowInstanceId: instance.id,
      stepOrder: currentStep.stepOrder,
      eligibleActors,
      decisionId: candidates.decisionId,
      evaluatedAt: candidates.evaluatedAt,
      metadata: {
        ...candidates.metadata,
        strategy: currentStep.strategy.toLowerCase(),
        batchEvaluated: candidates.actorIds.length,
        batchAuthorized: eligibleActors.length,
        evaluatedRuleIds,
      },
    };
      },
    );
  }

  async approve(input: ApproveWorkflowBody) {
    return withSpan(
      "workflow.service.approve",
      { workflowInstanceId: input.workflowInstanceId, actorId: input.actorId },
      async () => {
    const db = this.db as typeof prisma;
    const existingIdempotency = await db.idempotencyRecord.findFirst({
      where: {
        idempotencyKey: input.idempotencyKey,
        command: "approve",
        resourceId: input.workflowInstanceId,
      },
    });

    if (existingIdempotency) {
      const replayResponse = parseStoredResponse(existingIdempotency.responseHash);
      if (replayResponse) {
        return replayResponse;
      }
    }

    return db.$transaction(async (tx) => {
      let idempotencyRecordId: string;
      try {
        const reserved = await tx.idempotencyRecord.create({
          data: {
            idempotencyKey: input.idempotencyKey,
            command: "approve",
            resourceId: input.workflowInstanceId,
            status: "in_progress",
            responseHash: "{}",
          },
        });
        idempotencyRecordId = reserved.id;
      } catch {
        fail(
          "IDEMPOTENCY_IN_PROGRESS",
          "A command with this idempotency key is already being processed.",
          409,
        );
      }

      const instance = await tx.workflowInstance.findUnique({
        where: { id: input.workflowInstanceId },
        include: {
          template: {
            include: {
              steps: {
                orderBy: { stepOrder: "asc" },
              },
            },
          },
          stepInstances: true,
        },
      });

      if (!instance) {
        fail("WORKFLOW_NOT_FOUND", "Workflow instance not found.", 404);
      }

      if (instance.currentStepOrder === null) {
        fail("WORKFLOW_TERMINAL", "Workflow is already terminal.", 409);
      }

      const currentStep = instance.template.steps.find(
        (step) => step.stepOrder === instance.currentStepOrder,
      );

      if (!currentStep) {
        fail("STEP_NOT_FOUND", "Current step not found.", 500);
      }

      const activeStepInstance = instance.stepInstances.find(
        (stepInstance) =>
          stepInstance.stepId === currentStep.id &&
          stepInstance.status === WorkflowDecisionStatus.PENDING,
      );

      if (!activeStepInstance) {
        fail("STEP_ALREADY_RESOLVED", "Current step is already resolved.", 409);
      }

      const auth = await this.authEngine.canAct({
        actorId: input.actorId,
        requiredPermissionId: currentStep.requiredPermissionId,
        locationId: instance.template.locationId,
        action: "approve",
        workflowContext: {
          workflowInstanceId: instance.id,
          stepOrder: currentStep.stepOrder,
        },
      });

      if (!auth.authorized) {
        fail("AUTH_DENIED", `Approve denied: ${auth.reasonCode}`, 403);
      }

      const outputValidation = validateStepOutputs(
        activeStepInstance.outputSchemaSnapshot ?? currentStep.outputSchema,
        input.outputs,
      );
      if (!outputValidation.ok) {
        fail(outputValidation.code, outputValidation.message, 400);
      }

      await tx.workflowStepInstance.update({
        where: { id: activeStepInstance.id },
        data: {
          status: WorkflowDecisionStatus.APPROVED,
          actedById: input.actorId,
          actedAt: new Date(),
          comment: input.comment,
          signature: input.signature,
          outputs: input.outputs as Prisma.InputJsonValue | undefined,
          evaluatedRuleIds: activeStepInstance.evaluatedRuleIds,
        },
      });

      const routeDecision = evaluateRoutingRules(
        currentStep.routingRules,
        input.outputs,
      );
      const nextStepOrder = routeDecision.nextStepOrder ?? currentStep.stepOrder + 1;
      const nextStep = instance.template.steps.find(
        (step) => step.stepOrder === nextStepOrder,
      );

      let response: Record<string, unknown>;

      if (nextStep) {
        await tx.workflowStepInstance.create({
          data: {
            workflowId: instance.id,
            stepId: nextStep.id,
            status: WorkflowDecisionStatus.PENDING,
            outputSchemaSnapshot: nextStep.outputSchema as Prisma.InputJsonValue | undefined,
          },
        });

        const expectedVersion = instance.version;
        const updateCount = await tx.workflowInstance.updateMany({
          where: { id: instance.id, version: expectedVersion },
          data: {
            currentStepOrder: nextStep.stepOrder,
            version: { increment: 1 },
          },
        });
        if (updateCount.count !== 1) {
          fail(
            "VERSION_CONFLICT",
            "Workflow instance version conflict. Please retry the command.",
            409,
          );
        }

        const updated = await tx.workflowInstance.findUnique({
          where: { id: instance.id },
          select: { id: true, status: true, currentStepOrder: true },
        });

        if (!updated) {
          fail(
            "WORKFLOW_INSTANCE_NOT_FOUND",
            "Workflow instance not found after update.",
            500,
          );
        }

        response = {
          workflowInstanceId: updated.id,
          status: updated.status,
          currentStepOrder: updated.currentStepOrder,
        };

        await tx.workflowAuditEvent.create({
          data: {
            workflowId: instance.id,
            actorId: input.actorId,
            stepOrder: currentStep.stepOrder,
            action: "STEP_APPROVED",
            reasonCode: "APPROVE",
            metadata: {
              selectedNextStepOrder: nextStep.stepOrder,
              selectedPath: "next_step",
              evaluatedRuleIds: routeDecision.evaluatedRuleIds,
            },
          },
        });
      } else {
        const expectedVersion = instance.version;
        const updateCount = await tx.workflowInstance.updateMany({
          where: { id: instance.id, version: expectedVersion },
          data: {
            status: WorkflowInstanceStatus.APPROVED,
            currentStepOrder: null,
            version: { increment: 1 },
          },
        });
        if (updateCount.count !== 1) {
          fail(
            "VERSION_CONFLICT",
            "Workflow instance version conflict. Please retry the command.",
            409,
          );
        }

        const updated = await tx.workflowInstance.findUnique({
          where: { id: instance.id },
          select: { id: true, status: true, currentStepOrder: true },
        });

        if (!updated) {
          fail(
            "WORKFLOW_INSTANCE_NOT_FOUND",
            "Workflow instance not found after update.",
            500,
          );
        }

        response = {
          workflowInstanceId: updated.id,
          status: updated.status,
          currentStepOrder: updated.currentStepOrder,
        };

        await tx.workflowAuditEvent.create({
          data: {
            workflowId: instance.id,
            actorId: input.actorId,
            stepOrder: currentStep.stepOrder,
            action: "WORKFLOW_APPROVED",
            reasonCode: "APPROVE",
            metadata: {
              selectedNextStepOrder: null,
              selectedPath: "terminal",
              terminal: true,
              evaluatedRuleIds: routeDecision.evaluatedRuleIds,
            },
          },
        });
      }

      await tx.idempotencyRecord.update({
        where: { id: idempotencyRecordId },
        data: {
          status: "success",
          responseHash: JSON.stringify(response),
        },
      });

      return response;
    });
      },
    );
  }

  async decline(input: DeclineWorkflowBody) {
    return withSpan(
      "workflow.service.decline",
      { workflowInstanceId: input.workflowInstanceId, actorId: input.actorId },
      async () => {
    const db = this.db as typeof prisma;
    const existingIdempotency = await db.idempotencyRecord.findFirst({
      where: {
        idempotencyKey: input.idempotencyKey,
        command: "decline",
        resourceId: input.workflowInstanceId,
      },
    });

    if (existingIdempotency) {
      const replayResponse = parseStoredResponse(existingIdempotency.responseHash);
      if (replayResponse) {
        return replayResponse;
      }
    }

    return db.$transaction(async (tx) => {
      let idempotencyRecordId: string;
      try {
        const reserved = await tx.idempotencyRecord.create({
          data: {
            idempotencyKey: input.idempotencyKey,
            command: "decline",
            resourceId: input.workflowInstanceId,
            status: "in_progress",
            responseHash: "{}",
          },
        });
        idempotencyRecordId = reserved.id;
      } catch {
        fail(
          "IDEMPOTENCY_IN_PROGRESS",
          "A command with this idempotency key is already being processed.",
          409,
        );
      }

      const instance = await tx.workflowInstance.findUnique({
        where: { id: input.workflowInstanceId },
        include: {
          template: {
            include: {
              steps: true,
            },
          },
          stepInstances: true,
        },
      });

      if (!instance) {
        fail("WORKFLOW_NOT_FOUND", "Workflow instance not found.", 404);
      }

      if (instance.currentStepOrder === null) {
        fail("WORKFLOW_TERMINAL", "Workflow is already terminal.", 409);
      }

      const currentStep = instance.template.steps.find(
        (step) => step.stepOrder === instance.currentStepOrder,
      );

      if (!currentStep) {
        fail("STEP_NOT_FOUND", "Current step not found.", 500);
      }

      const activeStepInstance = instance.stepInstances.find(
        (stepInstance) =>
          stepInstance.stepId === currentStep.id &&
          stepInstance.status === WorkflowDecisionStatus.PENDING,
      );

      if (!activeStepInstance) {
        fail("STEP_ALREADY_RESOLVED", "Current step is already resolved.", 409);
      }

      const auth = await this.authEngine.canAct({
        actorId: input.actorId,
        requiredPermissionId: currentStep.requiredPermissionId,
        locationId: instance.template.locationId,
        action: "decline",
        workflowContext: {
          workflowInstanceId: instance.id,
          stepOrder: currentStep.stepOrder,
        },
      });

      if (!auth.authorized) {
        fail("AUTH_DENIED", `Decline denied: ${auth.reasonCode}`, 403);
      }

      await tx.workflowStepInstance.update({
        where: { id: activeStepInstance.id },
        data: {
          status: WorkflowDecisionStatus.DECLINED,
          actedById: input.actorId,
          actedAt: new Date(),
          comment: input.comment,
          signature: input.signature,
        },
      });

      const declineMode = input.declineMode ?? "TERMINAL";
      const approvedBeforeCurrent = instance.stepInstances
        .filter((stepInstance) => stepInstance.status === WorkflowDecisionStatus.APPROVED)
        .map((stepInstance) => ({
          stepOrder: getStepOrderById(instance.template.steps, stepInstance.stepId),
          actedById: stepInstance.actedById,
        }))
        .filter(
          (v): v is { stepOrder: number; actedById: string | null } =>
            typeof v.stepOrder === "number",
        )
        .filter((v) => v.stepOrder < currentStep.stepOrder)
        .sort((a, b) => b.stepOrder - a.stepOrder);

      const previousStepOrder = approvedBeforeCurrent[0]?.stepOrder ?? null;
      const previousActorId = approvedBeforeCurrent[0]?.actedById ?? null;

      const nextCurrentStepOrder =
        declineMode === "RETURN_PREVIOUS" && previousStepOrder !== null
          ? previousStepOrder
          : declineMode === "RETURN_CREATOR"
            ? 1
            : null;
      const nextStatus =
        declineMode === "TERMINAL" ? WorkflowInstanceStatus.DECLINED : WorkflowInstanceStatus.SUBMITTED;

      const expectedVersion = instance.version;
      const updateCount = await tx.workflowInstance.updateMany({
        where: { id: instance.id, version: expectedVersion },
        data: {
          status: nextStatus,
          currentStepOrder: nextCurrentStepOrder,
          version: { increment: 1 },
        },
      });
      if (updateCount.count !== 1) {
        fail(
          "VERSION_CONFLICT",
          "Workflow instance version conflict. Please retry the command.",
          409,
        );
      }

      const updated = await tx.workflowInstance.findUnique({
        where: { id: instance.id },
        select: { id: true, status: true, currentStepOrder: true },
      });

      if (!updated) {
        fail(
          "WORKFLOW_INSTANCE_NOT_FOUND",
          "Workflow instance not found after update.",
          500,
        );
      }

      if (nextCurrentStepOrder !== null) {
        const returnStep = instance.template.steps.find(
          (step) => step.stepOrder === nextCurrentStepOrder,
        );
        if (returnStep) {
          await tx.workflowStepInstance.create({
            data: {
              workflowId: instance.id,
              stepId: returnStep.id,
              status: WorkflowDecisionStatus.PENDING,
              outputSchemaSnapshot: returnStep.outputSchema as Prisma.InputJsonValue | undefined,
            },
          });
        }
      }

      const response = {
        workflowInstanceId: updated.id,
        status: updated.status,
        currentStepOrder: updated.currentStepOrder,
      };

      await tx.workflowAuditEvent.create({
        data: {
          workflowId: instance.id,
          actorId: input.actorId,
          stepOrder: currentStep.stepOrder,
          action: declineMode === "TERMINAL" ? "WORKFLOW_DECLINED" : "STEP_DECLINED",
          reasonCode: declineMode,
          metadata: {
            comment: input.comment,
            returnedToStepOrder: nextCurrentStepOrder,
            returnedToActorId:
              declineMode === "RETURN_PREVIOUS"
                ? previousActorId
                : declineMode === "RETURN_CREATOR"
                  ? instance.createdById
                  : null,
          },
        },
      });

      await tx.idempotencyRecord.update({
        where: { id: idempotencyRecordId },
        data: {
          status: "success",
          responseHash: JSON.stringify(response),
        },
      });

      return response;
    });
      },
    );
  }
}

export const workflowCommandService = new WorkflowCommandService();
export { WorkflowCommandError };
