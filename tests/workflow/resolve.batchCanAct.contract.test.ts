/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect } from "vitest";
import { WorkflowCommandService } from "@/modules/workflow/application/workflow-command-service";

function makeDb(overrides: Partial<any> = {}) {
  const base = {
    workflowInstance: {
      findUnique: async () => ({
        id: "wf-1",
        currentStepOrder: 1,
        template: {
          id: "tmpl-1",
          locationId: "loc-1",
          steps: [
            {
              id: "step-1",
              stepOrder: 1,
              requiredPermissionId: "perm-1",
              strategy: "ROLE",
              requiredRoles: ["role-A"],
              locationScope: "SAME",
            },
            { id: "step-2", stepOrder: 2, requiredPermissionId: "perm-2", strategy: "ROLE", requiredRoles: [], locationScope: "ALL" },
          ],
        },
      }),
    },
    workflowStepInstance: {
      updateMany: async () => ({ count: 1 }),
    },
  };
  return { ...base, ...overrides };
}

describe("resolveEligibleActors with batchCanAct", () => {
  it("filters candidates by batch auth decisions", async () => {
    const updates: unknown[] = [];
    const db = makeDb({
      workflowStepInstance: {
        updateMany: async (payload: unknown) => {
          updates.push(payload);
          return { count: 1 };
        },
      },
    });
    const authEngine = {
      batchCanAct: async () => [
        { authorized: true, reasonCode: "OK", source: "direct", decisionId: crypto.randomUUID(), evaluatedAt: new Date().toISOString() },
        { authorized: false, reasonCode: "DENY", source: "direct", decisionId: crypto.randomUUID(), evaluatedAt: new Date().toISOString() },
      ],
      canAct: async () => ({ authorized: true, reasonCode: "OK", source: "direct", decisionId: crypto.randomUUID(), evaluatedAt: new Date().toISOString() }),
    };
    const workflowPolicy = {
      resolveEligibleActors: async () => ({
        actorIds: ["u1", "u2"],
        decisionId: crypto.randomUUID(),
        evaluatedAt: new Date().toISOString(),
        metadata: { evaluatedRuleIds: ["rule-1"] },
      }),
    };
    const svc = new WorkflowCommandService(db as any, authEngine as any, workflowPolicy as any);

    const res = await svc.resolve({
      workflowInstanceId: "wf-1",
      actorId: "actor",
      candidateActorIds: ["u1", "u2"],
      candidateRolesByActorId: { u1: ["role-A"], u2: ["role-B"] },
      candidateLocationByActorId: { u1: "loc-1", u2: "loc-2" },
    } as any);

    expect(res.eligibleActors).toEqual(["u1"]);
    expect(res.metadata.batchEvaluated).toBe(2);
    expect(res.metadata.batchAuthorized).toBe(1);
    expect(res.metadata.evaluatedRuleIds).toEqual(["rule-1"]);
    expect(updates.length).toBe(1);
  });
});
