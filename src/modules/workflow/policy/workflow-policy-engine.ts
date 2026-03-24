import {
  resolveEligibleActorsOutputSchema,
  type ResolveEligibleActorsInput,
  type ResolveEligibleActorsOutput,
} from "@/modules/shared-contracts/workflow-auth.contract";
import { prisma } from "@/lib/prisma";

const RESOLVE_CACHE_TTL_MS = 5_000;
const resolveCache = new Map<string, { expiresAt: number; actorIds: string[] }>();

export interface WorkflowPolicyEngine {
  resolveEligibleActors(
    input: ResolveEligibleActorsInput,
  ): Promise<ResolveEligibleActorsOutput>;
}

export class WorkflowPolicyEngineStub implements WorkflowPolicyEngine {
  async resolveEligibleActors(
    input: ResolveEligibleActorsInput,
  ): Promise<ResolveEligibleActorsOutput> {
    const candidateActorIds = Array.isArray(input.workflowContext.candidateActorIds)
      ? (input.workflowContext.candidateActorIds as string[])
      : [];
    const managerActorId =
      typeof input.workflowContext.managerActorId === "string"
        ? input.workflowContext.managerActorId
        : undefined;
    const rolesByActorId =
      typeof input.workflowContext.candidateRolesByActorId === "object" &&
      input.workflowContext.candidateRolesByActorId
        ? (input.workflowContext.candidateRolesByActorId as Record<string, string[]>)
        : {};

    const roleEligibleActors = candidateActorIds.filter((actorId) => {
      const actorRoles = rolesByActorId[actorId] ?? [];
      return input.requiredRoles.length === 0
        ? true
        : actorRoles.some((roleId) => input.requiredRoles.includes(roleId));
    });

    let actorIds: string[];
    switch (input.strategy) {
      case "manager":
        actorIds = managerActorId ? [managerActorId] : [];
        break;
      case "role":
        actorIds = roleEligibleActors;
        break;
      case "permission":
        actorIds = candidateActorIds;
        break;
      case "combined":
        actorIds = Array.from(
          new Set([...(managerActorId ? [managerActorId] : []), ...roleEligibleActors]),
        );
        break;
      default:
        actorIds = [];
    }

    return resolveEligibleActorsOutputSchema.parse({
      actorIds,
      decisionId: crypto.randomUUID(),
      evaluatedAt: new Date().toISOString(),
      metadata: {
        reasonCode: "WORKFLOW_ENGINE_STUB",
        strategy: input.strategy,
      },
    });
  }
}

function parseEmployeeType(resourceType: string): string | undefined {
  if (resourceType.endsWith("_hrh")) return "HRH";
  if (resourceType.endsWith("_temp")) return "TEMP";
  return undefined;
}

export class WorkflowPolicyEngineDb implements WorkflowPolicyEngine {
  async resolveEligibleActors(
    input: ResolveEligibleActorsInput,
  ): Promise<ResolveEligibleActorsOutput> {
    const workflowInstanceId =
      typeof input.workflowContext.workflowInstanceId === "string"
        ? input.workflowContext.workflowInstanceId
        : undefined;
    const managerActorId =
      typeof input.workflowContext.managerActorId === "string"
        ? input.workflowContext.managerActorId
        : undefined;
    const locationScope =
      typeof input.workflowContext.locationScope === "string"
        ? input.workflowContext.locationScope.toLowerCase()
        : "all";

    if (!workflowInstanceId) {
      return new WorkflowPolicyEngineStub().resolveEligibleActors(input);
    }

    const instance = await prisma.workflowInstance.findUnique({
      where: { id: workflowInstanceId },
      include: {
        template: {
          select: {
            resourceType: true,
            locationId: true,
          },
        },
      },
    });

    if (!instance) {
      return resolveEligibleActorsOutputSchema.parse({
        actorIds: [],
        decisionId: crypto.randomUUID(),
        evaluatedAt: new Date().toISOString(),
        metadata: { reasonCode: "WORKFLOW_INSTANCE_NOT_FOUND" },
      });
    }

    const employeeType = parseEmployeeType(instance.template.resourceType);

    const baseWhere = {
      active: true,
      locationId: locationScope === "same" ? instance.template.locationId : undefined,
      employeeType,
    };
    const cacheKey = JSON.stringify({
      strategy: input.strategy,
      requiredRoles: input.requiredRoles.slice().sort(),
      locationScope,
      locationId: instance.template.locationId,
      employeeType,
      managerActorId: managerActorId ?? null,
    });
    const cached = resolveCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return resolveEligibleActorsOutputSchema.parse({
        actorIds: cached.actorIds,
        decisionId: crypto.randomUUID(),
        evaluatedAt: new Date().toISOString(),
        metadata: {
          reasonCode: "WORKFLOW_ENGINE_DB_RESOLVER_CACHE_HIT",
          strategy: input.strategy,
          locationScope,
        },
      });
    }

    let actorIds: string[] = [];
    if (input.strategy === "manager") {
      if (managerActorId) {
        const manager = await prisma.approverActor.findFirst({
          where: { ...baseWhere, id: managerActorId },
          select: { id: true },
        });
        actorIds = manager ? [manager.id] : [];
      }
    } else if (input.strategy === "role") {
      const actors = await prisma.approverActor.findMany({
        where: {
          ...baseWhere,
          roleId: { in: input.requiredRoles.length ? input.requiredRoles : undefined },
        },
        select: { id: true },
      });
      actorIds = actors.map((a) => a.id);
    } else if (input.strategy === "permission") {
      const actors = await prisma.approverActor.findMany({
        where: baseWhere,
        select: { id: true },
      });
      actorIds = actors.map((a) => a.id);
    } else {
      const roleActors = await prisma.approverActor.findMany({
        where: {
          ...baseWhere,
          roleId: { in: input.requiredRoles.length ? input.requiredRoles : undefined },
        },
        select: { id: true },
      });
      const manager = managerActorId
        ? await prisma.approverActor.findFirst({
            where: { ...baseWhere, id: managerActorId },
            select: { id: true },
          })
        : null;
      actorIds = Array.from(new Set([...(manager ? [manager.id] : []), ...roleActors.map((a) => a.id)]));
    }
    resolveCache.set(cacheKey, {
      actorIds,
      expiresAt: Date.now() + RESOLVE_CACHE_TTL_MS,
    });

    return resolveEligibleActorsOutputSchema.parse({
      actorIds,
      decisionId: crypto.randomUUID(),
      evaluatedAt: new Date().toISOString(),
      metadata: {
        reasonCode: "WORKFLOW_ENGINE_DB_RESOLVER",
        strategy: input.strategy,
        locationScope,
      },
    });
  }
}
