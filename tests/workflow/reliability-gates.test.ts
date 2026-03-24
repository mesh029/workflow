/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from "vitest";
import {
  WorkflowCommandError,
  WorkflowCommandService,
} from "@/modules/workflow/application/workflow-command-service";

describe("phase 3 reliability gates", () => {
  it("fails closed when auth engine is unavailable (no state mutation)", async () => {
    let stepUpdated = false;
    let workflowUpdated = false;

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
          stepInstances: [{ id: "si-1", stepId: "s1", status: "PENDING", evaluatedRuleIds: [] }],
        }),
        update: async () => {
          workflowUpdated = true;
          return {};
        },
      },
      $transaction: async (fn: any) =>
        fn({
          workflowInstance: db.workflowInstance,
          workflowStepInstance: db.workflowStepInstance,
          idempotencyRecord: db.idempotencyRecord,
          workflowAuditEvent: db.workflowAuditEvent,
        }),
    };

    const authUnavailable = {
      canAct: async () => {
        throw new Error("AUTH_UNAVAILABLE");
      },
      batchCanAct: async () => [],
    };

    const svc = new WorkflowCommandService(db as any, authUnavailable as any, {} as any);
    await expect(
      svc.approve({
        workflowInstanceId: "wf-1",
        actorId: "actor-1",
        idempotencyKey: "idem-auth-unavailable",
      } as any),
    ).rejects.toBeTruthy();

    expect(stepUpdated).toBe(false);
    expect(workflowUpdated).toBe(false);
  });

  it("prevents duplicate writes under concurrent same idempotency key attempts", async () => {
    let idempotencyCreated = 0;
    let stepUpdated = 0;
    let workflowUpdated = 0;

    const instanceState: any = {
      id: "wf-1",
      currentStepOrder: 1,
      version: 1,
      status: "SUBMITTED",
      template: {
        locationId: "loc-1",
        steps: [
          { id: "s1", stepOrder: 1, requiredPermissionId: "perm-1", outputSchema: null, routingRules: null },
        ],
      },
      stepInstances: [{ id: "si-1", stepId: "s1", status: "PENDING", evaluatedRuleIds: [] }],
    };

    const db = {
      idempotencyRecord: {
        findFirst: async () => null,
        create: async () => {
          idempotencyCreated += 1;
          if (idempotencyCreated > 1) {
            throw new Error("unique_violation");
          }
          return { id: "idem-unique-1" };
        },
        update: async () => ({}),
      },
      workflowAuditEvent: { create: async () => ({}) },
      workflowStepInstance: {
        update: async () => {
          stepUpdated += 1;
          return {};
        },
        create: async () => ({}),
      },
      workflowInstance: {
        findUnique: async () => instanceState,
        updateMany: async ({ where, data }: any) => {
          if (where?.version !== undefined && where.version !== instanceState.version) return { count: 0 };
          if (data?.status !== undefined) instanceState.status = data.status;
          if (data?.currentStepOrder !== undefined) instanceState.currentStepOrder = data.currentStepOrder;
          if (data?.version?.increment) instanceState.version += data.version.increment;
          else instanceState.version += 1;
          workflowUpdated += 1;
          return { count: 1 };
        },
        update: async () => {
          workflowUpdated += 1;
          return { id: "wf-1", status: "APPROVED", currentStepOrder: null };
        },
      },
      $transaction: async (fn: any) =>
        fn({
          workflowInstance: db.workflowInstance,
          workflowStepInstance: db.workflowStepInstance,
          idempotencyRecord: db.idempotencyRecord,
          workflowAuditEvent: db.workflowAuditEvent,
        }),
    };

    const auth = {
      canAct: async () => ({
        authorized: true,
        reasonCode: "OK",
        source: "direct",
        decisionId: crypto.randomUUID(),
        evaluatedAt: new Date().toISOString(),
      }),
      batchCanAct: async () => [],
    };

    const svc = new WorkflowCommandService(db as any, auth as any, {} as any);
    const [a, b] = await Promise.allSettled([
      svc.approve({
        workflowInstanceId: "wf-1",
        actorId: "actor-1",
        idempotencyKey: "same-key",
      } as any),
      svc.approve({
        workflowInstanceId: "wf-1",
        actorId: "actor-1",
        idempotencyKey: "same-key",
      } as any),
    ]);

    const fulfilled = [a, b].filter((r) => r.status === "fulfilled").length;
    const rejected = [a, b].filter((r) => r.status === "rejected").length;
    expect(fulfilled).toBe(1);
    expect(rejected).toBe(1);
    expect(stepUpdated).toBe(1);
    expect(workflowUpdated).toBe(1);

    const rejectedReason = (a.status === "rejected" ? a.reason : b.status === "rejected" ? b.reason : null) as
      | WorkflowCommandError
      | null;
    expect(rejectedReason?.code).toBe("IDEMPOTENCY_IN_PROGRESS");
  });
});
