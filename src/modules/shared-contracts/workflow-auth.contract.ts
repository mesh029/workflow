import { z } from "zod";

export const actorIdSchema = z.uuid();
export const permissionIdSchema = z.uuid();
export const locationIdSchema = z.uuid();

export const resolveEligibleActorsInputSchema = z.object({
  requiredPermissionId: permissionIdSchema,
  locationId: locationIdSchema,
  strategy: z.enum(["manager", "role", "permission", "combined"]),
  requiredRoles: z.array(z.uuid()).default([]),
  workflowContext: z.record(z.string(), z.unknown()).default({}),
});

export const resolveEligibleActorsOutputSchema = z.object({
  actorIds: z.array(actorIdSchema),
  decisionId: z.uuid(),
  evaluatedAt: z.string().datetime(),
  metadata: z.record(z.string(), z.unknown()).default({}),
});

export const isAuthorizedInputSchema = z.object({
  actorId: actorIdSchema,
  requiredPermissionId: permissionIdSchema,
  locationId: locationIdSchema,
  action: z.enum(["submit", "resolve", "approve", "decline", "adjust", "cancel"]),
  workflowContext: z.record(z.string(), z.unknown()).default({}),
});

export const isAuthorizedOutputSchema = z.object({
  authorized: z.boolean(),
  reasonCode: z.string(),
  source: z.enum(["direct", "delegation", "admin"]),
  decisionId: z.uuid(),
  evaluatedAt: z.string().datetime(),
  delegationId: z.uuid().nullable().optional(),
});

export type ResolveEligibleActorsInput = z.infer<
  typeof resolveEligibleActorsInputSchema
>;
export type ResolveEligibleActorsOutput = z.infer<
  typeof resolveEligibleActorsOutputSchema
>;
export type IsAuthorizedInput = z.infer<typeof isAuthorizedInputSchema>;
export type IsAuthorizedOutput = z.infer<typeof isAuthorizedOutputSchema>;
