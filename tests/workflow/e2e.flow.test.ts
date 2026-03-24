/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from "vitest";
import { WorkflowCommandService } from "@/modules/workflow/application/workflow-command-service";

function createFakeDb() {
  const template = {
    id: "tmpl-1",
    status: "ACTIVE",
    locationId: "loc-1",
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
      {
        id: "step-2",
        stepOrder: 2,
        requiredPermissionId: "perm-2",
        strategy: "ROLE",
        requiredRoles: [],
        locationScope: "ALL",
        outputSchema: null,
      },
    ],
  };

  const instances = new Map<string, any>();
  const stepInstances: any[] = [];
  const idempotency: any[] = [];
  const audits: any[] = [];

  const db = {
    workflowTemplate: {
      findFirst: async () => template,
    },
    workflowInstance: {
      create: async ({ data }: any) => {
        const created = {
          id: "wf-1",
          ...data,
          version: 1,
          template,
          stepInstances: [],
        };
        instances.set(created.id, created);
        return created;
      },
      findUnique: async ({ where }: any) => {
        const found = instances.get(where.id);
        if (!found) return null;
        const currentStepInstances = stepInstances.filter(
          (s) => s.workflowId === found.id,
        );
        return {
          ...found,
          template: {
            ...template,
            steps: [...template.steps],
          },
          stepInstances: currentStepInstances,
        };
      },
      updateMany: async ({ where, data }: any) => {
        const found = instances.get(where.id);
        if (!found) return { count: 0 };
        if (where.version !== undefined && where.version !== found.version) {
          return { count: 0 };
        }
        if (data?.status !== undefined) found.status = data.status;
        if (data?.currentStepOrder !== undefined) found.currentStepOrder = data.currentStepOrder;
        if (data?.version?.increment) {
          found.version += data.version.increment;
        } else {
          found.version += 1;
        }
        instances.set(where.id, found);
        return { count: 1 };
      },
      update: async ({ where, data }: any) => {
        const found = instances.get(where.id);
        const updated = { ...found, ...data };
        if (!updated.version) updated.version = 1;
        instances.set(where.id, updated);
        return updated;
      },
    },
    workflowStepInstance: {
      create: async ({ data }: any) => {
        const created = {
          id: `si-${stepInstances.length + 1}`,
          ...data,
          status: data.status,
        };
        stepInstances.push(created);
        return created;
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const stepInstance of stepInstances) {
          if (
            stepInstance.workflowId === where.workflowId &&
            stepInstance.stepId === where.stepId &&
            stepInstance.status === where.status
          ) {
            Object.assign(stepInstance, data);
            count += 1;
          }
        }
        return { count };
      },
      update: async ({ where, data }: any) => {
        const idx = stepInstances.findIndex((s) => s.id === where.id);
        if (idx >= 0) stepInstances[idx] = { ...stepInstances[idx], ...data };
        return stepInstances[idx];
      },
    },
    idempotencyRecord: {
      findFirst: async ({ where }: any) =>
        idempotency.find(
          (r) =>
            r.idempotencyKey === where.idempotencyKey &&
            r.command === where.command &&
            r.resourceId === where.resourceId,
        ) ?? null,
      create: async ({ data }: any) => {
        idempotency.push(data);
        return { id: `idem-${idempotency.length}`, ...data };
      },
      update: async ({ where, data }: any) => {
        const idx = idempotency.findIndex((r) => r.id === where.id);
        if (idx >= 0) idempotency[idx] = { ...idempotency[idx], ...data };
        return idempotency[idx];
      },
    },
    workflowAuditEvent: {
      create: async ({ data }: any) => {
        audits.push(data);
        return data;
      },
    },
    $transaction: async (fn: any) =>
      fn({
        workflowTemplate: db.workflowTemplate,
        workflowInstance: db.workflowInstance,
        workflowStepInstance: db.workflowStepInstance,
        idempotencyRecord: db.idempotencyRecord,
        workflowAuditEvent: db.workflowAuditEvent,
      }),
  };

  return { db, instances, stepInstances, idempotency, audits };
}

describe("workflow e2e command flow", () => {
  it("runs submit -> resolve -> approve -> approve terminal successfully", async () => {
    const { db, instances, stepInstances, audits } = createFakeDb();
    const authEngine = {
      canAct: async () => ({
        authorized: true,
        reasonCode: "OK",
        source: "direct",
        decisionId: crypto.randomUUID(),
        evaluatedAt: new Date().toISOString(),
      }),
      batchCanAct: async (inputs: any[]) =>
        inputs.map(() => ({
          authorized: true,
          reasonCode: "OK",
          source: "direct",
          decisionId: crypto.randomUUID(),
          evaluatedAt: new Date().toISOString(),
        })),
    };
    const workflowPolicy = {
      resolveEligibleActors: async () => ({
        actorIds: ["u-approver"],
        decisionId: crypto.randomUUID(),
        evaluatedAt: new Date().toISOString(),
        metadata: { evaluatedRuleIds: ["rule-1"] },
      }),
    };
    const svc = new WorkflowCommandService(
      db as any,
      authEngine as any,
      workflowPolicy as any,
    );

    const submitted = await svc.submit({
      templateId: "tmpl-1",
      resourceId: "res-1",
      actorId: "user-requester",
    } as any);
    expect(submitted.currentStepOrder).toBe(1);

    const resolved = await svc.resolve({
      workflowInstanceId: "wf-1",
      actorId: "user-requester",
      candidateActorIds: ["u-approver"],
      candidateRolesByActorId: { "u-approver": [] },
      candidateLocationByActorId: { "u-approver": "loc-1" },
    } as any);
    expect(resolved.eligibleActors).toEqual(["u-approver"]);

    const approvedStep1 = await svc.approve({
      workflowInstanceId: "wf-1",
      actorId: "u-approver",
      idempotencyKey: "idem-1",
    } as any);
    expect(approvedStep1.currentStepOrder).toBe(2);

    const approvedTerminal = await svc.approve({
      workflowInstanceId: "wf-1",
      actorId: "u-approver",
      idempotencyKey: "idem-2",
    } as any);
    expect(approvedTerminal.status).toBe("APPROVED");
    expect(approvedTerminal.currentStepOrder).toBeNull();

    expect(instances.get("wf-1").status).toBe("APPROVED");
    expect(stepInstances.length).toBeGreaterThanOrEqual(2);
    expect(audits.length).toBeGreaterThanOrEqual(3);
  });
});
