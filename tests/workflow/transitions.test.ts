/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect } from "vitest";
import { WorkflowCommandService } from "@/modules/workflow/application/workflow-command-service";

function dbForTwoStep() {
  const now = new Date();
  const instance = {
    id: "wf-1",
    currentStepOrder: 1,
    version: 1,
    template: {
      id: "tmpl-1",
      locationId: "loc-1",
      steps: [
        { id: "s1", stepOrder: 1, requiredPermissionId: "perm-1", strategy: "ROLE", requiredRoles: [], locationScope: "SAME" },
        { id: "s2", stepOrder: 2, requiredPermissionId: "perm-2", strategy: "ROLE", requiredRoles: [], locationScope: "ALL" },
      ],
    },
    stepInstances: [
      { id: "si1", stepId: "s1", status: "PENDING", actedById: null, actedAt: null, comment: null, signature: null, outputs: null, createdAt: now, updatedAt: now },
    ],
  };
  const db = {
    workflowInstance: {
      findUnique: async () => instance,
      updateMany: async ({ where, data }: any) => {
        if (where?.version !== instance.version) return { count: 0 };
        if (data?.status !== undefined) instance.status = data.status;
        if (data?.currentStepOrder !== undefined) instance.currentStepOrder = data.currentStepOrder;
        instance.version = instance.version + 1;
        return { count: 1 };
      },
      update: async ({ data }: any) => ({ ...instance, ...data }),
    },
    workflowStepInstance: {
      update: async () => ({}),
      create: async () => ({}),
    },
    idempotencyRecord: {
      findFirst: async () => null,
      create: async () => ({ id: "idem-1" }),
      update: async () => ({}),
    },
    workflowAuditEvent: {
      create: async () => ({}),
    },
    $transaction: async (fn: any) =>
      fn({
        workflowInstance: db.workflowInstance,
        workflowStepInstance: db.workflowStepInstance,
        idempotencyRecord: db.idempotencyRecord,
        workflowAuditEvent: db.workflowAuditEvent,
      }),
  };
  return db;
}

function dbForSingleStep() {
  const now = new Date();
  const instance = {
    id: "wf-terminal",
    currentStepOrder: 1,
    version: 1,
    template: {
      id: "tmpl-terminal",
      locationId: "loc-1",
      steps: [
        { id: "s1", stepOrder: 1, requiredPermissionId: "perm-1", strategy: "ROLE", requiredRoles: [], locationScope: "SAME" },
      ],
    },
    stepInstances: [
      { id: "si1", stepId: "s1", status: "PENDING", actedById: null, actedAt: null, comment: null, signature: null, outputs: null, createdAt: now, updatedAt: now },
    ],
  };
  const db = {
    workflowInstance: {
      findUnique: async () => instance,
      updateMany: async ({ where, data }: any) => {
        if (where?.version !== instance.version) return { count: 0 };
        if (data?.status !== undefined) instance.status = data.status;
        if (data?.currentStepOrder !== undefined) instance.currentStepOrder = data.currentStepOrder;
        instance.version = instance.version + 1;
        return { count: 1 };
      },
      update: async ({ data }: any) => ({ ...instance, ...data }),
    },
    workflowStepInstance: {
      update: async () => ({}),
      create: async () => {
        throw new Error("should not create next step for terminal approve");
      },
    },
    idempotencyRecord: {
      findFirst: async () => null,
      create: async () => ({ id: "idem-1" }),
      update: async () => ({}),
    },
    workflowAuditEvent: {
      create: async () => ({}),
    },
    $transaction: async (fn: any) =>
      fn({
        workflowInstance: db.workflowInstance,
        workflowStepInstance: db.workflowStepInstance,
        idempotencyRecord: db.idempotencyRecord,
        workflowAuditEvent: db.workflowAuditEvent,
      }),
  };
  return db;
}

describe("transitions", () => {
  it("approve moves to next step when exists", async () => {
    const auth = { canAct: async () => ({ authorized: true, reasonCode: "OK", source: "direct", decisionId: crypto.randomUUID(), evaluatedAt: new Date().toISOString() }) };
    const svc = new WorkflowCommandService(dbForTwoStep() as any, auth as any, {} as any);
    const res = await svc.approve({
      workflowInstanceId: "wf-1",
      actorId: "actor-1",
      idempotencyKey: "k1",
    } as any);
    expect(res.currentStepOrder).toBe(2);
  });

  it("decline makes workflow terminal", async () => {
    const auth = { canAct: async () => ({ authorized: true, reasonCode: "OK", source: "direct", decisionId: crypto.randomUUID(), evaluatedAt: new Date().toISOString() }) };
    const svc = new WorkflowCommandService(dbForTwoStep() as any, auth as any, {} as any);
    const res = await svc.decline({
      workflowInstanceId: "wf-1",
      actorId: "actor-1",
      idempotencyKey: "k2",
      comment: "reason",
    } as any);
    expect(res.currentStepOrder).toBeNull();
    expect(res.status).toBe("DECLINED");
  });

  it("approve on final step makes workflow terminal approved", async () => {
    const auth = { canAct: async () => ({ authorized: true, reasonCode: "OK", source: "direct", decisionId: crypto.randomUUID(), evaluatedAt: new Date().toISOString() }) };
    const svc = new WorkflowCommandService(dbForSingleStep() as any, auth as any, {} as any);
    const res = await svc.approve({
      workflowInstanceId: "wf-terminal",
      actorId: "actor-1",
      idempotencyKey: "k3",
    } as any);
    expect(res.currentStepOrder).toBeNull();
    expect(res.status).toBe("APPROVED");
  });
});
