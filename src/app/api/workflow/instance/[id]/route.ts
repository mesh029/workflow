import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const instance = await prisma.workflowInstance.findUnique({
    where: { id },
    select: {
      id: true,
      resourceId: true,
      status: true,
      currentStepOrder: true,
      template: {
        select: {
          id: true,
          resourceType: true,
          locationId: true,
          version: true,
          status: true,
        },
      },
      stepInstances: {
        select: {
          id: true,
          stepId: true,
          status: true,
          actedById: true,
          actedAt: true,
          comment: true,
          outputs: true,
          evaluatedRuleIds: true,
          createdAt: true,
        },
        orderBy: { createdAt: "asc" },
      },
      auditEvents: {
        select: {
          action: true,
          actorId: true,
          stepOrder: true,
          reasonCode: true,
          metadata: true,
          createdAt: true,
        },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!instance) {
    return NextResponse.json({ error: "NOT_FOUND" }, { status: 404 });
  }
  return NextResponse.json(instance, { status: 200 });
}

