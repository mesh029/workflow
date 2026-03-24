import { z } from "zod";

export const submitWorkflowBodySchema = z.object({
  templateId: z.uuid(),
  resourceId: z.uuid(),
  actorId: z.uuid(),
});

export const resolveWorkflowBodySchema = z.object({
  workflowInstanceId: z.uuid(),
  actorId: z.uuid(),
  candidateActorIds: z.array(z.uuid()).default([]),
  managerActorId: z.uuid().optional(),
  candidateRolesByActorId: z.record(z.uuid(), z.array(z.uuid())).default({}),
  candidateLocationByActorId: z.record(z.uuid(), z.uuid()).default({}),
});

export const approveWorkflowBodySchema = z.object({
  workflowInstanceId: z.uuid(),
  actorId: z.uuid(),
  outputs: z.record(z.string(), z.unknown()).optional(),
  comment: z.string().min(1).max(2_000).optional(),
  signature: z.string().min(1).max(2_000).optional(),
  idempotencyKey: z.string().min(8).max(128),
});

export const declineWorkflowBodySchema = z.object({
  workflowInstanceId: z.uuid(),
  actorId: z.uuid(),
  comment: z.string().min(1).max(2_000),
  declineMode: z
    .enum(["TERMINAL", "RETURN_PREVIOUS", "RETURN_CREATOR"])
    .default("TERMINAL"),
  signature: z.string().min(1).max(2_000).optional(),
  idempotencyKey: z.string().min(8).max(128),
});

export type SubmitWorkflowBody = z.infer<typeof submitWorkflowBodySchema>;
export type ResolveWorkflowBody = z.infer<typeof resolveWorkflowBodySchema>;
export type ApproveWorkflowBody = z.infer<typeof approveWorkflowBodySchema>;
export type DeclineWorkflowBody = z.infer<typeof declineWorkflowBodySchema>;
