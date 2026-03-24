/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from "vitest";
import { WorkflowCommandService } from "@/modules/workflow/application/workflow-command-service";

describe("HR -> Finance threshold routing", () => {
  it("routes by payable_amount threshold to expected next step", async () => {
    const template = {
      id: "tmpl-hr-fin",
      locationId: "loc-1",
      steps: [
        {
          id: "hr-step",
          stepOrder: 1,
          requiredPermissionId: "perm-hr",
          outputSchema: {
            fields: { payable_amount: { type: "number", required: true } },
          },
          routingRules: {
            rules: [
              { id: "r-high", field: "payable_amount", op: "gte", value: 1000, nextStepOrder: 3 },
              { id: "r-low", field: "payable_amount", op: "lte", value: 999, nextStepOrder: 2 },
            ],
          },
        },
        { id: "fin-analyst", stepOrder: 2, requiredPermissionId: "perm-fa" },
        { id: "fin-manager", stepOrder: 3, requiredPermissionId: "perm-fm" },
      ],
    };

    const createdSteps: any[] = [];
    const instance: any = {
      id: "wf-1",
      currentStepOrder: 1,
      version: 1,
      template,
      stepInstances: [{ id: "si-1", stepId: "hr-step", status: "PENDING", evaluatedRuleIds: [] }],
    };
    const db = {
      idempotencyRecord: {
        findFirst: async () => null,
        create: async () => ({ id: "idem-1" }),
        update: async () => ({}),
      },
      workflowAuditEvent: { create: async () => ({}) },
      workflowStepInstance: {
        update: async () => ({}),
        create: async ({ data }: any) => {
          createdSteps.push(data);
          return data;
        },
      },
      workflowInstance: {
        findUnique: async () => instance,
        updateMany: async ({ where, data }: any) => {
          if (where?.version !== undefined && where.version !== instance.version) return { count: 0 };
          if (data.status !== undefined) instance.status = data.status;
          if (data.currentStepOrder !== undefined) instance.currentStepOrder = data.currentStepOrder;
          if (data.version?.increment) instance.version += data.version.increment;
          else instance.version += 1;
          return { count: 1 };
        },
        update: async ({ data }: any) => ({
          id: "wf-1",
          status: data.status ?? "SUBMITTED",
          currentStepOrder: data.currentStepOrder ?? null,
          version: 2,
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

    const auth = {
      canAct: async () => ({
        authorized: true,
        reasonCode: "OK",
        source: "direct",
        decisionId: crypto.randomUUID(),
        evaluatedAt: new Date().toISOString(),
      }),
    };
    const svc = new WorkflowCommandService(db as any, auth as any, {} as any);

    const res = await svc.approve({
      workflowInstanceId: "wf-1",
      actorId: "hr-user",
      idempotencyKey: "idem-th",
      outputs: { payable_amount: 1500 },
    } as any);

    expect(res.currentStepOrder).toBe(3);
    expect(createdSteps[0].stepId).toBe("fin-manager");
  });
});
