/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from "vitest";
import { AuthCommandService } from "@/modules/auth/application/auth-command-service";

describe("AuthCommandService", () => {
  const validInput = {
    actorId: crypto.randomUUID(),
    requiredPermissionId: crypto.randomUUID(),
    locationId: crypto.randomUUID(),
    action: "approve",
    workflowContext: {},
  } as const;

  it("authorizes a single request via auth engine", async () => {
    const svc = new AuthCommandService({
      canAct: async () => ({
        authorized: true,
        reasonCode: "OK",
        source: "direct",
        decisionId: crypto.randomUUID(),
        evaluatedAt: new Date().toISOString(),
      }),
      batchCanAct: async () => [],
    } as any);

    const decision = await svc.authorize(validInput);
    expect(decision.authorized).toBe(true);
    expect(decision.reasonCode).toBe("OK");
  });

  it("batch authorizes with schema validation", async () => {
    const svc = new AuthCommandService({
      canAct: async () => ({
        authorized: true,
        reasonCode: "OK",
        source: "direct",
        decisionId: crypto.randomUUID(),
        evaluatedAt: new Date().toISOString(),
      }),
      batchCanAct: async (inputs) =>
        inputs.map(() => ({
          authorized: false,
          reasonCode: "DENY",
          source: "direct",
          decisionId: crypto.randomUUID(),
          evaluatedAt: new Date().toISOString(),
        })),
    } as any);

    const decisions = await svc.batchAuthorize([validInput, validInput]);
    expect(decisions).toHaveLength(2);
    expect(decisions.every((d) => d.reasonCode === "DENY")).toBe(true);
  });
});

