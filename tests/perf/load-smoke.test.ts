/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from "vitest";
import { WorkflowCommandService } from "@/modules/workflow/application/workflow-command-service";
import {
  getAndResetTiming,
  incrementDbQueryCount,
  runWithRequestContext,
} from "@/lib/context";

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx] ?? 0;
}

const perfEnabled = process.env.PERF_LOAD_TESTS === "true";
const itPerf = perfEnabled ? it : it.skip;

describe("Phase 3 load-test scaffolding (resolver + approve/decline)", () => {
  itPerf("resolve: respects query budget under repeated calls", async () => {
    const iterations = Number(process.env.PERF_ITERATIONS ?? 100);
    const budgetQueries = 8;

    const auth = {
      canAct: async () => ({
        authorized: true,
        reasonCode: "OK",
        source: "direct",
        decisionId: crypto.randomUUID(),
        evaluatedAt: new Date().toISOString(),
        delegationId: null,
      }),
      batchCanAct: async (inputs: any[]) =>
        inputs.map((input) => ({
          authorized: true,
          reasonCode: "OK",
          source: "direct",
          decisionId: crypto.randomUUID(),
          evaluatedAt: new Date().toISOString(),
          delegationId: null,
          // Keep fields that some contract parsers may expect
          actorId: input.actorId,
        })),
    };

    const workflowPolicy = {
      resolveEligibleActors: async (input: any) => {
        const candidateActorIds = Array.isArray(input.workflowContext?.candidateActorIds)
          ? (input.workflowContext.candidateActorIds as string[])
          : [];
        const actorIds =
          input.strategy === "manager" && input.workflowContext?.managerActorId
            ? [input.workflowContext.managerActorId]
            : candidateActorIds;
        return {
          actorIds,
          decisionId: crypto.randomUUID(),
          evaluatedAt: new Date().toISOString(),
          metadata: { reasonCode: "PERF_STUB", strategy: input.strategy },
        };
      },
    };

    const template = {
      id: "tmpl-1",
      locationId: "loc-1",
      steps: [
        {
          id: "s1",
          stepOrder: 1,
          requiredPermissionId: "perm-1",
          strategy: "ROLE",
          requiredRoles: [],
          locationScope: "ALL",
        },
      ],
    };

    const actorIds = Array.from({ length: 20 }, (_, i) => `a-${i}`);

    const measureOne = async (i: number) => {
      // Fresh state per iteration (load scaffolding, not a realistic mutation path).
      const db = {
        workflowInstance: {
          findUnique: async () => {
            incrementDbQueryCount();
            return {
              id: "wf-1",
              status: "SUBMITTED",
              currentStepOrder: 1,
              template,
            };
          },
        },
        workflowStepInstance: {
          updateMany: async () => {
            incrementDbQueryCount();
            return { count: 1 };
          },
        },
      };

      const svc = new WorkflowCommandService(db as any, auth as any, workflowPolicy as any);

      return runWithRequestContext(`perf-resolve-${i}`, async () => {
        const result = await svc.resolve({
          workflowInstanceId: "wf-1",
          actorId: "requester",
          candidateActorIds: actorIds,
          managerActorId: undefined,
          candidateRolesByActorId: {},
          candidateLocationByActorId: Object.fromEntries(actorIds.map((id) => [id, "loc-1"])),
        } as any);

        const timing = getAndResetTiming();
        return { result, timing };
      });
    };

    const timings: number[] = [];
    const queryCounts: number[] = [];

    for (let i = 0; i < iterations; i++) {
      const { timing } = await measureOne(i);
      timings.push(timing.elapsedMs);
      queryCounts.push(timing.dbQueryCount);
    }

    queryCounts.forEach((q) => expect(q).toBeLessThanOrEqual(budgetQueries));
    const sorted = [...timings].sort((a, b) => a - b);
    const p95 = percentile(sorted, 95);

    // With a stubbed engine/db, this should be very low. Keep threshold high to avoid CI flakes.
    expect(p95).toBeLessThanOrEqual(200);
  });

  itPerf("approve/decline: respects query budget under repeated terminal calls", async () => {
    const iterations = Number(process.env.PERF_ITERATIONS ?? 100);
    const approveBudgetQueries = 12;
    const declineBudgetQueries = 12;

    const auth = {
      canAct: async () => ({
        authorized: true,
        reasonCode: "OK",
        source: "direct",
        decisionId: crypto.randomUUID(),
        evaluatedAt: new Date().toISOString(),
        delegationId: null,
      }),
      batchCanAct: async () => [],
    };

    const outputSchema = { fields: { payable_amount: { type: "number", required: true } } };

    const template = {
      id: "tmpl-1",
      locationId: "loc-1",
      steps: [
        {
          id: "s1",
          stepOrder: 1,
          requiredPermissionId: "perm-1",
          outputSchema,
          routingRules: null,
          strategy: "ROLE",
          requiredRoles: [],
          locationScope: "ALL",
        },
      ],
    };

    const makeTerminalApproveDb = () => {
      const instance: any = {
        id: "wf-1",
        status: "SUBMITTED",
        currentStepOrder: 1,
        version: 1,
        template,
        stepInstances: [
          {
            id: "si-active",
            stepId: "s1",
            status: "PENDING",
            actedById: null,
            actedAt: null,
            comment: null,
            signature: null,
            outputs: null,
            evaluatedRuleIds: [],
            outputSchemaSnapshot: outputSchema,
          },
        ],
      };

      return {
        idempotencyRecord: {
          findFirst: async () => {
            incrementDbQueryCount();
            return null;
          },
          create: async ({ data }: any) => {
            incrementDbQueryCount();
            void data;
            return { id: `idem-${crypto.randomUUID()}` };
          },
          update: async () => {
            incrementDbQueryCount();
            return {};
          },
        },
        workflowAuditEvent: {
          create: async () => {
            incrementDbQueryCount();
            return {};
          },
        },
        workflowStepInstance: {
          update: async () => {
            incrementDbQueryCount();
            return {};
          },
          create: async () => {
            // Not expected for terminal approval; keep it to satisfy interface.
            incrementDbQueryCount();
            return {};
          },
        },
        workflowInstance: {
          findUnique: async () => {
            incrementDbQueryCount();
            return instance;
          },
          updateMany: async ({ where, data }: any) => {
            incrementDbQueryCount();
            if (where?.version !== undefined && where.version !== instance.version) return { count: 0 };
            if (data?.currentStepOrder !== undefined) instance.currentStepOrder = data.currentStepOrder;
            if (data?.status !== undefined) instance.status = data.status;
            if (data?.version?.increment) instance.version += data.version.increment;
            else instance.version += 1;
            return { count: 1 };
          },
        },
        $transaction: async (fn: any) => {
          incrementDbQueryCount();
          return fn({
            idempotencyRecord: makeTxProxy("idempotency"),
            workflowAuditEvent: makeTxProxy("audit"),
            workflowStepInstance: makeTxProxy("step"),
            workflowInstance: makeTxProxy("instance"),
          });
        },
      } as any;

      function makeTxProxy(kind: string) {
        // Each tx proxy call increments the same request-scoped counter.
        switch (kind) {
          case "idempotency":
            return {
              create: async (args: any) => (void args, instanceIdempotencyCreate()),
              update: async (args: any) => (void args, instanceIdempotencyUpdate()),
              findFirst: async () => null,
            };
          case "audit":
            return {
              create: async () => (incrementDbQueryCount(), {}),
            };
          case "step":
            return {
              update: async () => (incrementDbQueryCount(), {}),
              create: async () => (incrementDbQueryCount(), {}),
            };
          case "instance":
            return {
              findUnique: async () => (incrementDbQueryCount(), instance),
              updateMany: async ({ where, data }: any) => {
                incrementDbQueryCount();
                if (where?.version !== undefined && where.version !== instance.version) return { count: 0 };
                if (data?.currentStepOrder !== undefined) instance.currentStepOrder = data.currentStepOrder;
                if (data?.status !== undefined) instance.status = data.status;
                if (data?.version?.increment) instance.version += data.version.increment;
                else instance.version += 1;
                return { count: 1 };
              },
            };
          default:
            return {};
        }
      }

      function instanceIdempotencyCreate() {
        incrementDbQueryCount();
        return { id: `idem-${crypto.randomUUID()}` };
      }
      function instanceIdempotencyUpdate() {
        incrementDbQueryCount();
        return {};
      }
    };

    const makeTerminalDeclineDb = () => {
      const instance: any = {
        id: "wf-1",
        status: "SUBMITTED",
        currentStepOrder: 1,
        version: 1,
        template,
        stepInstances: [
          {
            id: "si-active",
            stepId: "s1",
            status: "PENDING",
          },
        ],
      };

      return {
        idempotencyRecord: {
          findFirst: async () => {
            incrementDbQueryCount();
            return null;
          },
          create: async (args: any) => {
            incrementDbQueryCount();
            void args;
            return { id: `idem-${crypto.randomUUID()}` };
          },
          update: async () => {
            incrementDbQueryCount();
            return {};
          },
        },
        workflowAuditEvent: {
          create: async () => {
            incrementDbQueryCount();
            return {};
          },
        },
        workflowStepInstance: {
          update: async () => {
            incrementDbQueryCount();
            // Mark step as declined for realism.
            instance.stepInstances[0].status = "DECLINED";
            return {};
          },
          create: async () => {
            incrementDbQueryCount();
            return {};
          },
        },
        workflowInstance: {
          findUnique: async () => {
            incrementDbQueryCount();
            return instance;
          },
          updateMany: async ({ where, data }: any) => {
            incrementDbQueryCount();
            if (where?.version !== undefined && where.version !== instance.version) return { count: 0 };
            if (data?.currentStepOrder !== undefined) instance.currentStepOrder = data.currentStepOrder;
            if (data?.status !== undefined) instance.status = data.status;
            if (data?.version?.increment) instance.version += data.version.increment;
            else instance.version += 1;
            return { count: 1 };
          },
        },
        $transaction: async (fn: any) => {
          incrementDbQueryCount();
          return fn({
            idempotencyRecord: {
              create: async (args: any) => (void args, incrementDbQueryCount(), { id: `idem-${crypto.randomUUID()}` }),
              update: async () => (incrementDbQueryCount(), {}),
            },
            workflowAuditEvent: { create: async () => (incrementDbQueryCount(), {}) },
            workflowStepInstance: { update: async () => (incrementDbQueryCount(), (instance.stepInstances[0].status = "DECLINED"), {}) },
            workflowInstance: {
              findUnique: async () => (incrementDbQueryCount(), instance),
              updateMany: async ({ where, data }: any) => {
                incrementDbQueryCount();
                if (where?.version !== undefined && where.version !== instance.version) return { count: 0 };
                if (data?.currentStepOrder !== undefined) instance.currentStepOrder = data.currentStepOrder;
                if (data?.status !== undefined) instance.status = data.status;
                if (data?.version?.increment) instance.version += data.version.increment;
                else instance.version += 1;
                return { count: 1 };
              },
            },
          });
        },
      } as any;
    };

    const measureApproveOne = async (i: number) => {
      const db = makeTerminalApproveDb();
      const svc = new WorkflowCommandService(db as any, auth as any, {} as any);

      return runWithRequestContext(`perf-approve-${i}`, async () => {
        await svc.approve({
          workflowInstanceId: "wf-1",
          actorId: "actor-1",
          idempotencyKey: `idem-approve-${i}`,
          comment: "ok",
          outputs: { payable_amount: 1500 },
        } as any);
        return getAndResetTiming();
      });
    };

    const measureDeclineOne = async (i: number) => {
      const db = makeTerminalDeclineDb();
      const svc = new WorkflowCommandService(db as any, auth as any, {} as any);

      return runWithRequestContext(`perf-decline-${i}`, async () => {
        await svc.decline({
          workflowInstanceId: "wf-1",
          actorId: "actor-1",
          idempotencyKey: `idem-decline-${i}`,
          comment: "ok",
        } as any);
        return getAndResetTiming();
      });
    };

    const approveQueryCounts: number[] = [];
    const declineQueryCounts: number[] = [];
    const approveTimings: number[] = [];
    const declineTimings: number[] = [];

    for (let i = 0; i < iterations; i++) {
      const approveTiming = await measureApproveOne(i);
      approveTimings.push(approveTiming.elapsedMs);
      approveQueryCounts.push(approveTiming.dbQueryCount);

      const declineTiming = await measureDeclineOne(i);
      declineTimings.push(declineTiming.elapsedMs);
      declineQueryCounts.push(declineTiming.dbQueryCount);
    }

    approveQueryCounts.forEach((q) => expect(q).toBeLessThanOrEqual(approveBudgetQueries));
    declineQueryCounts.forEach((q) => expect(q).toBeLessThanOrEqual(declineBudgetQueries));

    const approveP95 = percentile([...approveTimings].sort((a, b) => a - b), 95);
    const declineP95 = percentile([...declineTimings].sort((a, b) => a - b), 95);

    expect(approveP95).toBeLessThanOrEqual(250);
    expect(declineP95).toBeLessThanOrEqual(250);
  });
});

