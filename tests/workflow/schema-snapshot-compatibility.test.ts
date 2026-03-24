/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from "vitest";
import { WorkflowCommandService } from "@/modules/workflow/application/workflow-command-service";

describe("schema snapshot compatibility", () => {
  it("validates outputs against step-instance snapshot, not mutated template schema", async () => {
    const wfState: any = {
      id: "wf-1",
      currentStepOrder: 1,
      version: 1,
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
                new_required_field: { type: "string", required: true },
              },
            },
            routingRules: null,
          },
        ],
      },
      stepInstances: [
        {
          id: "si-1",
          stepId: "s1",
          status: "PENDING",
          evaluatedRuleIds: [],
          // Snapshot captured at instance creation time (older schema)
          outputSchemaSnapshot: {
            fields: {
              payable_amount: { type: "number", required: true },
            },
          },
        },
      ],
    };

    const db = {
      idempotencyRecord: {
        findFirst: async () => null,
        create: async () => ({ id: "idem-1" }),
        update: async () => ({}),
      },
      workflowAuditEvent: {
        create: async () => ({}),
      },
      workflowStepInstance: {
        update: async () => ({}),
        create: async () => ({}),
      },
      workflowInstance: {
        updateMany: async ({ where, data }: any) => {
          // optimistic lock for this test: assume correct version
          if (where?.version !== undefined && where.version !== wfState.version) {
            return { count: 0 };
          }
          if (data?.status !== undefined) wfState.status = data.status;
          if (data?.currentStepOrder !== undefined) wfState.currentStepOrder = data.currentStepOrder;
          if (data?.version?.increment) wfState.version += data.version.increment;
          else wfState.version += 1;
          return { count: 1 };
        },
        findUnique: async () => wfState,
        update: async () => ({
          ...wfState,
          status: "APPROVED",
          currentStepOrder: null,
          version: wfState.version + 1,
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
    const result = await svc.approve({
      workflowInstanceId: "wf-1",
      actorId: "approver-1",
      idempotencyKey: "idem-snapshot-1",
      outputs: { payable_amount: 1200 },
    } as any);

    expect(result.status).toBe("APPROVED");
    expect(result.currentStepOrder).toBeNull();
  });
});
