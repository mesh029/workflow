/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from "vitest";
import {
  WorkflowCommandError,
  WorkflowCommandService,
} from "@/modules/workflow/application/workflow-command-service";

function denyAuthEngine() {
  return {
    canAct: async () => ({
      authorized: false,
      reasonCode: "DENY_FOR_TEST",
      source: "direct",
      decisionId: crypto.randomUUID(),
      evaluatedAt: new Date().toISOString(),
    }),
    batchCanAct: async () => [],
  };
}

function dbForUnauthorizedPaths() {
  const counters = {
    workflowCreates: 0,
    stepUpdates: 0,
    workflowUpdates: 0,
  };
  const template = {
    id: "tmpl-1",
    locationId: "loc-1",
    status: "ACTIVE",
    steps: [
      {
        id: "step-1",
        stepOrder: 1,
        requiredPermissionId: "perm-1",
        strategy: "ROLE",
        requiredRoles: [],
        locationScope: "SAME",
        outputSchema: null,
      },
    ],
  };
  const instance = {
    id: "wf-1",
    currentStepOrder: 1,
    status: "SUBMITTED",
    template,
    stepInstances: [{ id: "si-1", stepId: "step-1", status: "PENDING" }],
  };

  const db = {
    workflowTemplate: {
      findFirst: async () => template,
    },
    workflowInstance: {
      create: async () => {
        counters.workflowCreates += 1;
        return { id: "wf-created", currentStepOrder: 1, status: "SUBMITTED" };
      },
      findUnique: async () => instance,
      update: async () => {
        counters.workflowUpdates += 1;
        return instance;
      },
    },
    workflowStepInstance: {
      create: async () => ({}),
      update: async () => {
        counters.stepUpdates += 1;
        return {};
      },
    },
    workflowAuditEvent: {
      create: async () => ({}),
    },
    idempotencyRecord: {
      findFirst: async () => null,
      create: async () => ({}),
    },
    $transaction: async (fn: any) =>
      fn({
        workflowTemplate: db.workflowTemplate,
        workflowInstance: db.workflowInstance,
        workflowStepInstance: db.workflowStepInstance,
        workflowAuditEvent: db.workflowAuditEvent,
        idempotencyRecord: db.idempotencyRecord,
      }),
  };

  return { db, counters };
}

describe("unauthorized command blocking", () => {
  it("blocks submit/resolve/approve/decline with AUTH_DENIED and no state mutation", async () => {
    const { db, counters } = dbForUnauthorizedPaths();
    const svc = new WorkflowCommandService(
      db as any,
      denyAuthEngine() as any,
      {
        resolveEligibleActors: async () => ({
          actorIds: ["u1"],
          decisionId: crypto.randomUUID(),
          evaluatedAt: new Date().toISOString(),
          metadata: {},
        }),
      } as any,
    );

    await expect(
      svc.submit({
        templateId: "tmpl-1",
        resourceId: "res-1",
        actorId: "actor-1",
      } as any),
    ).rejects.toMatchObject<Partial<WorkflowCommandError>>({
      code: "AUTH_DENIED",
      statusCode: 403,
    });

    await expect(
      svc.resolve({
        workflowInstanceId: "wf-1",
        actorId: "actor-1",
        candidateActorIds: ["u1"],
        candidateRolesByActorId: { u1: [] },
        candidateLocationByActorId: { u1: "loc-1" },
      } as any),
    ).rejects.toMatchObject<Partial<WorkflowCommandError>>({
      code: "AUTH_DENIED",
      statusCode: 403,
    });

    await expect(
      svc.approve({
        workflowInstanceId: "wf-1",
        actorId: "actor-1",
        idempotencyKey: "i1",
      } as any),
    ).rejects.toMatchObject<Partial<WorkflowCommandError>>({
      code: "AUTH_DENIED",
      statusCode: 403,
    });

    await expect(
      svc.decline({
        workflowInstanceId: "wf-1",
        actorId: "actor-1",
        comment: "nope",
        idempotencyKey: "i2",
      } as any),
    ).rejects.toMatchObject<Partial<WorkflowCommandError>>({
      code: "AUTH_DENIED",
      statusCode: 403,
    });

    expect(counters.workflowCreates).toBe(0);
    expect(counters.stepUpdates).toBe(0);
    expect(counters.workflowUpdates).toBe(0);
  });
});
