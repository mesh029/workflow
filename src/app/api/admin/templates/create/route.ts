import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { withSpan } from "@/lib/tracing";
import { runWithRequestContext, getAndResetTiming } from "@/lib/context";
import { getOrCreateRequestId } from "@/lib/request-id";
import { log } from "@/lib/logger";

const stepSchema = z.object({
  stepOrder: z.number().int().min(1),
  requiredPermissionId: z.string().uuid(),
  strategy: z.enum(["MANAGER", "ROLE", "PERMISSION", "COMBINED"]),
  requiredRoles: z.array(z.string().uuid()).default([]),
  locationScope: z.enum(["SAME", "ALL"]).default("SAME"),
  allowDecline: z.boolean().default(true),
  allowAdjust: z.boolean().default(false),
  outputSchema: z.record(z.string(), z.unknown()).optional(),
  routingRules: z.record(z.string(), z.unknown()).optional(),
});

const createTemplateBody = z.object({
  resourceType: z.string().min(1).max(128),
  locationId: z.string().uuid(),
  activate: z.boolean().default(false),
  steps: z.array(stepSchema).min(1),
});

export async function POST(request: Request) {
  const requestId = getOrCreateRequestId(request.headers);
  return runWithRequestContext(requestId, async () => {
    return withSpan("admin.templates.create", { requestId }, async () => {
      try {
        const body = createTemplateBody.parse(await request.json());

        const latest = await prisma.workflowTemplate.findFirst({
          where: {
            resourceType: body.resourceType,
            locationId: body.locationId,
          },
          orderBy: { version: "desc" },
          select: { version: true },
        });
        const nextVersion = (latest?.version ?? 0) + 1;

        const created = await prisma.workflowTemplate.create({
          data: {
            resourceType: body.resourceType,
            locationId: body.locationId,
            version: nextVersion,
            status: body.activate ? "ACTIVE" : "DRAFT",
            steps: {
              create: body.steps.map((s) => ({
                stepOrder: s.stepOrder,
                requiredPermissionId: s.requiredPermissionId,
                strategy: s.strategy,
                requiredRoles: s.requiredRoles,
                locationScope: s.locationScope,
                allowDecline: s.allowDecline,
                allowAdjust: s.allowAdjust,
                outputSchema: s.outputSchema as unknown as Prisma.InputJsonValue | undefined,
                routingRules: s.routingRules as unknown as Prisma.InputJsonValue | undefined,
              })),
            },
          },
          include: { steps: true },
        });

        const { elapsedMs } = getAndResetTiming();
        log("info", "admin.templates.create.completed", {
          requestId,
          elapsedMs,
          templateId: created.id,
          version: created.version,
          status: created.status,
        });
        return NextResponse.json(
          { templateId: created.id, version: created.version, status: created.status },
          { status: 201 },
        );
      } catch (error) {
        const { elapsedMs } = getAndResetTiming();
        log("error", "admin.templates.create.failed", {
          requestId,
          elapsedMs,
          error: String((error as Error)?.message ?? error),
        });
        return NextResponse.json({ error: "CREATE_TEMPLATE_FAILED" }, { status: 400 });
      }
    });
  });
}

