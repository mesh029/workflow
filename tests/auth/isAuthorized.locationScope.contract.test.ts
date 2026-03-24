/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect } from "vitest";
import { AuthPolicyEngineStub } from "@/modules/auth/policy/auth-policy-engine";

describe("isAuthorized location scope", () => {
  const auth = new AuthPolicyEngineStub();

  it("denies when scope is same and actor location differs", async () => {
    const res = await auth.canAct({
      actorId: crypto.randomUUID(),
      requiredPermissionId: crypto.randomUUID(),
      locationId: "loc-A",
      action: "resolve",
      workflowContext: { locationScope: "same", actorLocationId: "loc-B" },
    } as any);
    expect(res.authorized).toBe(false);
    expect(res.reasonCode).toBe("LOCATION_SCOPE_MISMATCH");
  });

  it("allows check progression (to engine default) when scope is all", async () => {
    const res = await auth.canAct({
      actorId: crypto.randomUUID(),
      requiredPermissionId: crypto.randomUUID(),
      locationId: "loc-A",
      action: "resolve",
      workflowContext: { locationScope: "all", actorLocationId: "loc-B" },
    } as any);
    // Default stub is deny unless DEV_AUTH_ALLOW_ALL=true; we only assert that it didn't fail on scope mismatch.
    expect(res.reasonCode).not.toBe("LOCATION_SCOPE_MISMATCH");
  });
});
