/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from "vitest";
import {
  WorkflowCommandError,
  WorkflowCommandService,
} from "@/modules/workflow/application/workflow-command-service";

function allowAuth() {
  return {
    canAct: async () => ({
      authorized: true,
      reasonCode: "OK",
      source: "direct",
      decisionId: crypto.randomUUID(),
      evaluatedAt: new Date().toISOString(),
    }),
    batchCanAct: async () => [],
  };
}

describe("Phase 2 behavior guards", () => {
  it("fails closed for undefined output variables", async () => {
    const db = {
      idempotencyRecord: {
        findFirst: async () => null,
        create: async () => ({ id: "idem-1" }),
        update: async () => ({}),
      },
      workflowAuditEvent: { create: async () => ({}) },
      workflowStepInstance: { update: async () => ({}) },
      workflowInstance: {
        findUnique: async () => ({
          id: "wf-1",
          currentStepOrder: 1,
          template: {
            locationId: "loc-1",
            steps: [
              {
                id: "s1",
                stepOrder: 1,
                requiredPermissionId: "perm-1",
                outputSchema: {
                  fields: {
                    payable_amount: { type: "number", required: true },
                  },
                },
                routingRules: null,
              },
            ],
          },
          stepInstances: [{ id: "si-1", stepId: "s1", status: "PENDING", evaluatedRuleIds: [] }],
        }),
        update: async () => ({ id: "wf-1", status: "APPROVED", currentStepOrder: null }),
      },
      $transaction: async (fn: any) =>
        fn({
          workflowInstance: db.workflowInstance,
          workflowStepInstance: db.workflowStepInstance,
          idempotencyRecord: db.idempotencyRecord,
          workflowAuditEvent: db.workflowAuditEvent,
        }),
    };
    const svc = new WorkflowCommandService(db as any, allowAuth() as any, {} as any);

    await expect(
      svc.approve({
        workflowInstanceId: "wf-1",
        actorId: "a1",
        idempotencyKey: "idem-x",
        outputs: { payable_amount: 10, rogue_field: true },
      } as any),
    ).rejects.toMatchObject<Partial<WorkflowCommandError>>({
      code: "OUTPUT_FIELD_UNDEFINED",
      statusCode: 400,
    });
  });

  it("keeps outputs immutable once step is no longer pending", async () => {
    let stepUpdated = false;
    const db = {
      idempotencyRecord: {
        findFirst: async () => null,
        create: async () => ({ id: "idem-1" }),
        update: async () => ({}),
      },
      workflowAuditEvent: { create: async () => ({}) },
      workflowStepInstance: {
        update: async () => {
          stepUpdated = true;
          return {};
        },
      },
      workflowInstance: {
        findUnique: async () => ({
          id: "wf-1",
          currentStepOrder: 1,
          template: {
            locationId: "loc-1",
            steps: [{ id: "s1", stepOrder: 1, requiredPermissionId: "perm-1", outputSchema: null, routingRules: null }],
          },
          // no pending step means already completed/immutable
          stepInstances: [{ id: "si-1", stepId: "s1", status: "APPROVED", evaluatedRuleIds: [] }],
        }),
      },
      $transaction: async (fn: any) =>
        fn({
          workflowInstance: db.workflowInstance,
          workflowStepInstance: db.workflowStepInstance,
          idempotencyRecord: db.idempotencyRecord,
          workflowAuditEvent: db.workflowAuditEvent,
        }),
    };
    const svc = new WorkflowCommandService(db as any, allowAuth() as any, {} as any);

    await expect(
      svc.approve({
        workflowInstanceId: "wf-1",
        actorId: "a1",
        idempotencyKey: "idem-y",
        outputs: { payable_amount: 20 },
      } as any),
    ).rejects.toMatchObject<Partial<WorkflowCommandError>>({
      code: "STEP_ALREADY_RESOLVED",
      statusCode: 409,
    });
    expect(stepUpdated).toBe(false);
  });
});
