import {
  isAuthorizedOutputSchema,
  type IsAuthorizedInput,
  type IsAuthorizedOutput,
} from "@/modules/shared-contracts/workflow-auth.contract";
import { emitCounterMetric, emitLatencyMetric } from "@/lib/metrics";
import {
  getAuthDecisionFromCache,
  setAuthDecisionInCache,
} from "@/modules/auth/cache/auth-decision-cache";

export interface AuthPolicyEngine {
  canAct(input: IsAuthorizedInput): Promise<IsAuthorizedOutput>;
  batchCanAct(inputs: IsAuthorizedInput[]): Promise<IsAuthorizedOutput[]>;
}

export class AuthPolicyEngineStub implements AuthPolicyEngine {
  async canAct(input: IsAuthorizedInput): Promise<IsAuthorizedOutput> {
    const startedAt = Date.now();
    const cached = await getAuthDecisionFromCache(input);
    if (cached) {
      emitCounterMetric("auth.cache.lookup", 1, { result: "hit" });
      emitLatencyMetric("auth.cache.lookup_ms", Date.now() - startedAt, {
        result: "hit",
      });
      return cached;
    }

    const actorLocationId =
      typeof input.workflowContext.actorLocationId === "string"
        ? input.workflowContext.actorLocationId
        : undefined;
    const locationScope =
      typeof input.workflowContext.locationScope === "string"
        ? input.workflowContext.locationScope
        : undefined;
    const locationAllowed =
      locationScope !== "same" ||
      !actorLocationId ||
      actorLocationId === input.locationId;

    if (!locationAllowed) {
      const decision = isAuthorizedOutputSchema.parse({
        authorized: false,
        reasonCode: "LOCATION_SCOPE_MISMATCH",
        source: "direct",
        decisionId: crypto.randomUUID(),
        evaluatedAt: new Date().toISOString(),
        delegationId: null,
      });
      await setAuthDecisionInCache(input, decision);
      emitCounterMetric("auth.cache.lookup", 1, { result: "miss" });
      emitLatencyMetric("auth.cache.lookup_ms", Date.now() - startedAt, {
        result: "miss",
      });
      return decision;
    }

    if (process.env.DEV_AUTH_ALLOW_ALL === "true") {
      const decision = isAuthorizedOutputSchema.parse({
        authorized: true,
        reasonCode: "DEV_BYPASS_ALLOW_ALL",
        source: "admin",
        decisionId: crypto.randomUUID(),
        evaluatedAt: new Date().toISOString(),
        delegationId: null,
      });
      await setAuthDecisionInCache(input, decision);
      emitCounterMetric("auth.cache.lookup", 1, { result: "miss" });
      emitLatencyMetric("auth.cache.lookup_ms", Date.now() - startedAt, {
        result: "miss",
      });
      return decision;
    }

    void input;

    const decision = isAuthorizedOutputSchema.parse({
      authorized: false,
      reasonCode: "AUTH_ENGINE_NOT_IMPLEMENTED",
      source: "direct",
      decisionId: crypto.randomUUID(),
      evaluatedAt: new Date().toISOString(),
      delegationId: null,
    });
    await setAuthDecisionInCache(input, decision);
    emitCounterMetric("auth.cache.lookup", 1, { result: "miss" });
    emitLatencyMetric("auth.cache.lookup_ms", Date.now() - startedAt, {
      result: "miss",
    });
    return decision;
  }

  async batchCanAct(inputs: IsAuthorizedInput[]): Promise<IsAuthorizedOutput[]> {
    return Promise.all(inputs.map((input) => this.canAct(input)));
  }
}
