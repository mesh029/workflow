/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect } from "vitest";
import { WorkflowCommandService } from "@/modules/workflow/application/workflow-command-service";

describe("WorkflowCommandService.approve idempotency", () => {
  it("returns stored response when idempotency record exists", async () => {
    const stored = {
      workflowInstanceId: "11111111-1111-1111-1111-111111111111",
      status: "APPROVED",
      currentStepOrder: null,
    };

    const mockDb = {
      idempotencyRecord: {
        findFirst: async () => ({
          responseHash: JSON.stringify(stored),
        }),
      },
    } as unknown;

    const svc = new WorkflowCommandService(mockDb);
    const res = await svc.approve({
      workflowInstanceId: "11111111-1111-1111-1111-111111111111",
      actorId: "22222222-2222-2222-2222-222222222222",
      idempotencyKey: "abc-123",
    } as any);

    expect(res).toEqual(stored);
  });

  it("does not execute transactional write path on duplicate retry", async () => {
    let transactionCalled = false;
    const mockDb = {
      idempotencyRecord: {
        findFirst: async () => ({
          responseHash: JSON.stringify({
            workflowInstanceId: "11111111-1111-1111-1111-111111111111",
            status: "APPROVED",
            currentStepOrder: null,
          }),
        }),
      },
      $transaction: async () => {
        transactionCalled = true;
        throw new Error("should not run transaction when idempotency replay exists");
      },
    } as unknown;

    const svc = new WorkflowCommandService(mockDb);
    await svc.approve({
      workflowInstanceId: "11111111-1111-1111-1111-111111111111",
      actorId: "22222222-2222-2222-2222-222222222222",
      idempotencyKey: "abc-123",
    } as any);

    expect(transactionCalled).toBe(false);
  });
});
